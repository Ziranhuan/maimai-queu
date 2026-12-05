import type { AnnouncementEvent } from '../types/queue';

type AudioWindow = Window & { webkitAudioContext?: typeof AudioContext };
type AnnouncementView = {
  gameName: string;
  cabinetLabel: string;
  players: string[];
  playMode: string;
  remark?: string;
};

let audioContext: AudioContext | null = null;
let announcementChain: Promise<void> = Promise.resolve();
const retainedUtterances = new Set<SpeechSynthesisUtterance>();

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

export async function playCalloutChime(): Promise<void> {
  const context = getAudioContext();
  // Audio must first be unlocked from a click/touch handler. Never block a callout on autoplay policy.
  if (!context || context.state !== 'running') return;
  try {
    const start = context.currentTime + 0.025;
    [523.25, 659.25, 783.99].forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const at = start + index * 0.13;
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(frequency, at);
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.13, at + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.42);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.onended = () => {
        oscillator.disconnect();
        gain.disconnect();
      };
      oscillator.start(at);
      oscillator.stop(at + 0.45);
    });
  } catch {
    // A closing/suspended device must not interrupt queue operations.
  }
}

function spokenValue(value: string | undefined): string {
  return (value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180);
}

export function formatAnnouncementText(event: AnnouncementEvent): string {
  const item = event as unknown as AnnouncementView;
  const names = item.players.map(spokenValue).filter(Boolean).join(' 和 ') || '下一位玩家';
  const game = spokenValue(item.gameName);
  const cabinet = spokenValue(item.cabinetLabel);
  const destination = cabinet.startsWith(game) && game ? cabinet : [game, cabinet].filter(Boolean).join(' ');
  const remark = spokenValue(item.remark);
  const soloRemark = item.playMode === 'solo' && remark ? `，单人游玩，备注：${remark}` : '';
  return `请 ${names}，前往 ${destination || '指定机台'} 上机游玩${soloRemark}`;
}

function speak(text: string): Promise<void> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'zh-CN';
    utterance.rate = 0.95;
    utterance.pitch = 1.03;
    utterance.volume = 1;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      if (timer !== undefined) clearTimeout(timer);
      retainedUtterances.delete(utterance);
      utterance.onend = null;
      utterance.onerror = null;
      resolve();
    };
    try {
      const voices = window.speechSynthesis.getVoices();
      const chinese = voices.find((voice) => /^zh[-_]CN$/i.test(voice.lang) && voice.localService)
        ?? voices.find((voice) => /^zh[-_]CN$/i.test(voice.lang))
        ?? voices.find((voice) => /^zh/i.test(voice.lang));
      if (chinese) utterance.voice = chinese;
      utterance.onend = finish;
      utterance.onerror = finish;
      retainedUtterances.add(utterance);
      timer = setTimeout(finish, Math.min(60000, Math.max(15000, text.length * 450)));
      window.speechSynthesis.speak(utterance);
    } catch {
      finish();
    }
  });
}

export function announceCallout(
  event: AnnouncementEvent,
  options: { playChime?: boolean; speakVoice?: boolean } = {},
): Promise<void> {
  const text = formatAnnouncementText(event);
  const run = async () => {
    if (options.playChime !== false) {
      await playCalloutChime();
      if (options.speakVoice !== false && audioContext?.state === 'running') {
        await new Promise<void>((resolve) => setTimeout(resolve, 500));
      }
    }
    if (options.speakVoice !== false) await speak(text);
  };
  const result = announcementChain.then(run, run).catch(() => undefined);
  announcementChain = result;
  return result;
}

export async function playTestAnnouncement(): Promise<void> {
  await unlockAudio();
  await announceCallout({
    id: `speech-test-${Date.now()}`,
    gameId: 'maimai',
    gameName: '舞萌 maimai DX',
    cabinetLabel: '1号机',
    players: ['玩家A', '玩家B'],
    playMode: 'duo',
    remark: '',
    createdAt: new Date().toISOString(),
  } as unknown as AnnouncementEvent);
}
