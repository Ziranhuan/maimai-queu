import type { AnnouncementEvent } from '../types/queue';

type AudioWindow = Window & { webkitAudioContext?: typeof AudioContext };
type AnnouncementView = {
  gameName: string;
  cabinetLabel: string;
  players: string[];
  playMode: string;
  remark?: string;
  phase?: 'calling' | 'playing';
};

export type VoicePlaybackError = 'unsupported' | 'not-allowed' | 'voice-unavailable' | 'timeout' | 'failed';
type VoicePlaybackResult = { voice: boolean; voiceError?: VoicePlaybackError };
export type AnnouncementPlaybackResult = VoicePlaybackResult & { chime: boolean };

let audioContext: AudioContext | null = null;
let announcementChain: Promise<void> = Promise.resolve();
let gesturePlayback: Promise<AnnouncementPlaybackResult> | null = null;
const retainedUtterances = new Set<SpeechSynthesisUtterance>();
const VOICES_WAIT_MS = 1200;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    if (audioContext?.state === 'closed') audioContext = null;
    if (!audioContext) {
      const Constructor = window.AudioContext ?? (window as AudioWindow).webkitAudioContext;
      if (!Constructor) return null;
      audioContext = new Constructor();
    }
    return audioContext;
  } catch {
    return null;
  }
}

export async function unlockAudio(): Promise<boolean> {
  const context = getAudioContext();
  if (!context) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    if (context.state !== 'running') {
      await Promise.race([
        context.resume(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Audio activation timed out')), 1500);
        }),
      ]);
    }
    if (context.state !== 'running') return false;
    const source = context.createBufferSource();
    source.buffer = context.createBuffer(1, 1, context.sampleRate);
    source.connect(context.destination);
    source.onended = () => source.disconnect();
    source.start();
    return true;
  } catch {
    return false;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export function playCalloutChime(): Promise<boolean> {
  const context = getAudioContext();
  // Web Audio and SpeechSynthesis have independent mobile autoplay permissions.
  if (!context || context.state !== 'running') return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    const nodes: { oscillator: OscillatorNode; gain: GainNode }[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    let ended = 0;
    let finished = false;
    const finish = (success: boolean) => {
      if (finished) return;
      finished = true;
      if (timer !== undefined) clearTimeout(timer);
      for (const { oscillator, gain } of nodes) {
        oscillator.onended = null;
        try {
          if (!success) oscillator.stop();
          oscillator.disconnect();
          gain.disconnect();
        } catch {
          // A device can close while a chime is finishing.
        }
      }
      resolve(success);
    };
    try {
      const start = context.currentTime + 0.025;
      timer = setTimeout(() => finish(false), 2000);
      [523.25, 659.25, 783.99].forEach((frequency, index) => {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        nodes.push({ oscillator, gain });
        const at = start + index * 0.13;
        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(frequency, at);
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(0.13, at + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.42);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.onended = () => {
          ended += 1;
          if (ended === 3) finish(context.state === 'running');
        };
        oscillator.start(at);
        oscillator.stop(at + 0.45);
      });
    } catch {
      finish(false);
    }
  });
}

function spokenValue(value: string | undefined): string {
  return (value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180);
}

export function formatAnnouncementText(event: AnnouncementEvent): string {
  const item = event as AnnouncementView;
  const names = item.players.map(spokenValue).filter(Boolean).join(' 和 ') || '下一位玩家';
  const game = spokenValue(item.gameName);
  const cabinet = spokenValue(item.cabinetLabel);
  const destination = (cabinet.startsWith(game) && game ? cabinet : [game, cabinet].filter(Boolean).join(' ')) || '指定机台';
  const remark = spokenValue(item.remark);
  const soloRemark = item.playMode === 'solo' && remark ? `，单人游玩，备注：${remark}` : '';
  if (item.phase === 'calling') return `请 ${names}，前往 ${destination} 确认上机${soloRemark}`;
  if (item.phase === 'playing') return `${names}，已确认在 ${destination} 上机游玩${soloRemark}`;
  return `请 ${names}，前往 ${destination} 上机游玩${soloRemark}`;
}

function getSpeechSynthesis(): SpeechSynthesis | null {
  if (typeof window === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined') return null;
  try {
    return window.speechSynthesis ?? null;
  } catch {
    return null;
  }
}

function availableVoices(synthesis: SpeechSynthesis): SpeechSynthesisVoice[] {
  try {
    return synthesis.getVoices();
  } catch {
    return [];
  }
}

function chineseVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | undefined {
  return voices.find((voice) => /^zh[-_]CN$/i.test(voice.lang) && voice.localService)
    ?? voices.find((voice) => /^zh[-_]CN$/i.test(voice.lang))
    ?? voices.find((voice) => /^zh/i.test(voice.lang));
}

// Browsers frequently populate getVoices() after the first call. Do not overwrite
// onvoiceschanged: other components may also be waiting for the device's voices.
function waitForVoices(synthesis: SpeechSynthesis): {
  ready: Promise<SpeechSynthesisVoice[]>;
  stop: () => void;
} {
  const initial = availableVoices(synthesis);
  if (initial.length) return { ready: Promise.resolve(initial), stop: () => undefined };
  let stop: () => void = () => undefined;
  const ready = new Promise<SpeechSynthesisVoice[]>((resolve) => {
    let finished = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let poll: ReturnType<typeof setInterval> | undefined;
    let removeListener: () => void = () => undefined;
    const finish = () => {
      if (finished) return;
      finished = true;
      if (timer !== undefined) clearTimeout(timer);
      if (poll !== undefined) clearInterval(poll);
      removeListener();
      resolve(availableVoices(synthesis));
    };
    const check = () => {
      if (availableVoices(synthesis).length) finish();
    };
    stop = finish;
    if (typeof synthesis.addEventListener === 'function') {
      synthesis.addEventListener('voiceschanged', check);
      removeListener = () => synthesis.removeEventListener('voiceschanged', check);
    }
    poll = setInterval(check, 100);
    timer = setTimeout(finish, VOICES_WAIT_MS);
    check();
  });
  return { ready, stop };
}

function voiceFailure(error: string | undefined): VoicePlaybackError {
  if (error === 'not-allowed') return 'not-allowed';
  if (error === 'voice-unavailable' || error === 'language-unavailable') return 'voice-unavailable';
  return 'failed';
}

function startSpeech(
  synthesis: SpeechSynthesis,
  text: string,
  voices: SpeechSynthesisVoice[],
): Promise<VoicePlaybackResult> {
  return new Promise<VoicePlaybackResult>((resolve) => {
    let utterance: SpeechSynthesisUtterance;
    try {
      utterance = new SpeechSynthesisUtterance(text);
    } catch {
      resolve({ voice: false, voiceError: 'failed' });
      return;
    }
    utterance.lang = 'zh-CN';
    utterance.rate = 0.95;
    utterance.pitch = 1.03;
    utterance.volume = 1;
    const voice = chineseVoice(voices);
    if (voice) utterance.voice = voice;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let finished = false;
    let started = false;
    const loading = voices.length ? null : waitForVoices(synthesis);
    const finish = (result: VoicePlaybackResult) => {
      if (finished) return;
      finished = true;
      if (timer !== undefined) clearTimeout(timer);
      loading?.stop();
      retainedUtterances.delete(utterance);
      utterance.onstart = null;
      utterance.onend = null;
      utterance.onerror = null;
      resolve(result);
    };
    const setDeadline = (milliseconds: number) => {
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => {
        // A stuck utterance must not prevent all later queued announcements.
        finish({ voice: false, voiceError: 'timeout' });
        try {
          synthesis.cancel();
        } catch {
          // The failure result still reaches the caller when cancel is unavailable.
        }
      }, milliseconds);
    };
    loading?.ready.then((loaded) => {
      // A click must submit speech immediately, even before voices are loaded.
      // If it is still pending, attach the now-available Chinese voice.
      const loadedVoice = chineseVoice(loaded);
      if (!finished && !started && loadedVoice) {
        try {
          utterance.voice = loadedVoice;
        } catch {
          // The default zh-CN voice can still play on engines that lock this property.
        }
      }
    });
    try {
      utterance.onstart = () => {
        started = true;
        setDeadline(Math.min(60000, Math.max(15000, text.length * 450)));
      };
      utterance.onend = () => finish({ voice: true });
      utterance.onerror = (event) => finish({ voice: false, voiceError: voiceFailure(event?.error) });
      retainedUtterances.add(utterance);
      setDeadline(Math.min(60000, Math.max(15000, text.length * 450)));
      if (synthesis.paused) synthesis.resume();
      synthesis.speak(utterance);
      // Some mobile engines remain paused after adding an utterance.
      if (synthesis.paused) synthesis.resume();
    } catch {
      finish({ voice: false, voiceError: 'failed' });
    }
  });
}

function speak(text: string, fromGesture = false): Promise<VoicePlaybackResult> {
  const synthesis = getSpeechSynthesis();
  if (!synthesis) return Promise.resolve({ voice: false, voiceError: 'unsupported' });
  if (fromGesture) {
    // Deliberately no await/.then before this call: Web Audio's resume promise
    // does NOT unlock SpeechSynthesis on Safari/iOS or mobile Chromium.
    const voices = availableVoices(synthesis);
    const initial = startSpeech(synthesis, text, voices);
    return initial.then(async (result) => {
      if (voices.length || result.voiceError !== 'voice-unavailable') return result;
      // The gesture submission may prime a device whose voices are not ready yet.
      // Retry once only for a native unavailable-voice error, never for permission errors.
      const loaded = await waitForVoices(synthesis).ready;
      return chineseVoice(loaded) ? startSpeech(synthesis, text, loaded) : result;
    }).catch(() => ({ voice: false, voiceError: 'failed' }));
  }
  const loading = waitForVoices(synthesis);
  return loading.ready.then((voices) => startSpeech(synthesis, text, voices))
    .catch(() => ({ voice: false, voiceError: 'failed' }));
}

export function announceCallout(
  event: AnnouncementEvent,
  options: { playChime?: boolean; speakVoice?: boolean } = {},
): Promise<AnnouncementPlaybackResult> {
  const text = formatAnnouncementText(event);
  const run = async (): Promise<AnnouncementPlaybackResult> => {
    // A gesture test cannot be deferred to this promise queue, but pending
    // callouts can wait for it rather than overlap its chime or voice.
    if (gesturePlayback) await gesturePlayback;
    const chime = options.playChime !== false && await playCalloutChime();
    const voice = options.speakVoice !== false ? await speak(text) : { voice: false };
    return { ...voice, chime };
  };
  const result: Promise<AnnouncementPlaybackResult> = announcementChain.then(run, run)
    .catch(() => ({ voice: false, chime: false, voiceError: 'failed' }));
  announcementChain = result.then(() => undefined);
  return result;
}

// Call this function directly in the click/touch handler, not after another
// async operation. Only a real speech onend is success, not an unlocked chime.
export function playTestAnnouncement(): Promise<AnnouncementPlaybackResult> {
  const text = formatAnnouncementText({
    id: `speech-test-${Date.now()}`,
    gameId: 'maimai',
    gameName: '舞萌 maimai DX',
    cabinetLabel: '1号机',
    players: ['玩家A', '玩家B'],
    playMode: 'duo',
    remark: '',
    phase: 'calling',
    createdAt: new Date().toISOString(),
  } as AnnouncementEvent);
  const voice = speak(text, true);
  const chime = unlockAudio().then((unlocked) => unlocked ? playCalloutChime() : false);
  const result = Promise.all([voice, chime]).then(([voice, chime]) => ({ ...voice, chime }));
  gesturePlayback = result;
  void result.then(() => {
    if (gesturePlayback === result) gesturePlayback = null;
  });
  // Native SpeechSynthesis serializes any already-speaking utterance with the
  // synchronous gesture utterance. Later callouts wait for the entire test.
  announcementChain = Promise.all([announcementChain, result]).then(() => undefined);
  return result;
}
