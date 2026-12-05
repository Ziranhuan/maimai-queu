import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnnouncementEvent } from '../../types/queue';

type SpeechModule = typeof import('../speech');

class MockUtterance {
  text: string;
  lang = '';
  rate = 1;
  pitch = 1;
  volume = 1;
  voice: SpeechSynthesisVoice | null = null;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((event?: { error?: string }) => void) | null = null;

  constructor(text: string) {
    this.text = text;
  }
}

function voice(lang: string, localService = true): SpeechSynthesisVoice {
  return { lang, localService, name: lang, voiceURI: lang, default: false };
}

function speechMock(voices: SpeechSynthesisVoice[] = [voice('zh-CN')]) {
  const target = new EventTarget();
  const spoken: MockUtterance[] = [];
  const synthesis = {
    paused: false,
    voices,
    spoken,
    getVoices: vi.fn(() => synthesis.voices),
    speak: vi.fn((utterance: MockUtterance) => { spoken.push(utterance); }),
    resume: vi.fn(() => { synthesis.paused = false; }),
    cancel: vi.fn(),
    addEventListener: vi.fn(target.addEventListener.bind(target)),
    removeEventListener: vi.fn(target.removeEventListener.bind(target)),
    dispatchEvent: target.dispatchEvent.bind(target),
  };
  return synthesis;
}

function audioMock(state: AudioContextState = 'running') {
  const oscillators: ReturnType<typeof makeOscillator>[] = [];
  const gains: ReturnType<typeof makeGain>[] = [];
  function makeOscillator() {
    return {
      type: '',
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      disconnect: vi.fn(),
      onended: null as (() => void) | null,
      start: vi.fn(),
      stop: vi.fn(),
    };
  }
  function makeGain() {
    return {
      gain: {
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
      disconnect: vi.fn(),
    };
  }
  const bufferSource = {
    buffer: null,
    connect: vi.fn(),
    disconnect: vi.fn(),
    onended: null as (() => void) | null,
    start: vi.fn(),
  };
  const context = {
    state,
    currentTime: 0,
    sampleRate: 48000,
    destination: {},
    oscillators,
    gains,
    bufferSource,
    resume: vi.fn(async () => { context.state = 'running'; }),
    createBuffer: vi.fn(() => ({})),
    createBufferSource: vi.fn(() => bufferSource),
    createOscillator: vi.fn(() => {
      const oscillator = makeOscillator();
      oscillators.push(oscillator);
      return oscillator;
    }),
    createGain: vi.fn(() => {
      const gain = makeGain();
      gains.push(gain);
      return gain;
    }),
    endChime: () => { oscillators.forEach((oscillator) => oscillator.onended?.()); },
  };
  return context;
}

const announcement = (patch: Partial<AnnouncementEvent> & { phase?: 'calling' | 'playing' } = {}): AnnouncementEvent => ({
  id: 'call-1',
  gameId: 'maimai',
  gameName: '舞萌 maimai DX',
  cabinetLabel: '1号机',
  players: ['小雨', '小熊'],
  playMode: 'duo',
  remark: '',
  createdAt: '2026-12-05T07:00:00.000Z',
  ...patch,
});

async function flushPromises(): Promise<void> {
  for (let index = 0; index < 12; index += 1) await Promise.resolve();
}

let speech: SpeechModule;
let synthesis: ReturnType<typeof speechMock>;
let context: ReturnType<typeof audioMock>;

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers();
  synthesis = speechMock();
  context = audioMock();
  vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance);
  vi.stubGlobal('window', {
    speechSynthesis: synthesis,
    AudioContext: class { constructor() { return context; } },
  });
  speech = await import('../speech');
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('announcement wording', () => {
  it('keeps legacy events compatible and avoids duplicated game names', () => {
    expect(speech.formatAnnouncementText(announcement())).toBe('请 小雨 和 小熊，前往 舞萌 maimai DX 1号机 上机游玩');
    expect(speech.formatAnnouncementText(announcement({ cabinetLabel: '舞萌 maimai DX 1号机' })))
      .toBe('请 小雨 和 小熊，前往 舞萌 maimai DX 1号机 上机游玩');
  });

  it('calls players to confirm seating, then announces the confirmed playing phase', () => {
    expect(speech.formatAnnouncementText(announcement({ phase: 'calling' }))).toContain('前往 舞萌 maimai DX 1号机 确认上机');
    const playing = speech.formatAnnouncementText(announcement({ phase: 'playing' }));
    expect(playing).toBe('小雨 和 小熊，已确认在 舞萌 maimai DX 1号机 上机游玩');
    expect(playing).not.toContain('请');
  });

  it('sanitizes spoken values, retains solo remarks and uses missing-value fallbacks', () => {
    expect(speech.formatAnnouncementText(announcement({
      players: [' \u0000 小雨\n ', ' '], gameName: '', cabinetLabel: '', playMode: 'solo', remark: '  单刷\t录手元  ',
    }))).toBe('请 小雨，前往 指定机台 上机游玩，单人游玩，备注：单刷 录手元');
    expect(speech.formatAnnouncementText(announcement({ players: [] }))).toContain('下一位玩家');
    expect(speech.formatAnnouncementText(announcement({ remark: '双人无需播报备注' }))).not.toContain('备注');
    expect(speech.formatAnnouncementText(announcement({ players: ['长'.repeat(200)] }))).toContain('长'.repeat(180));
    expect(speech.formatAnnouncementText(announcement({ players: ['长'.repeat(200)] }))).not.toContain('长'.repeat(181));
  });
});

describe('independent mobile gesture activation', () => {
  it('submits real speech synchronously, before a suspended AudioContext resume settles', async () => {
    context.state = 'suspended';
    let finishResume!: () => void;
    context.resume.mockImplementation(() => new Promise<void>((resolve) => {
      finishResume = () => { context.state = 'running'; resolve(); };
    }));
    const result = speech.playTestAnnouncement();
    expect(synthesis.speak).toHaveBeenCalledOnce();
    expect(synthesis.spoken[0].text).toContain('确认上机');
    expect(context.resume).toHaveBeenCalledOnce();
    expect(synthesis.speak.mock.invocationCallOrder[0]).toBeLessThan(context.resume.mock.invocationCallOrder[0]);
    synthesis.spoken[0].onend?.();
    finishResume();
    await flushPromises();
    context.endChime();
    await expect(result).resolves.toEqual({ voice: true, chime: true });
  });

  it('still speaks synchronously while getVoices initially returns an empty list', async () => {
    synthesis.voices = [];
    const result = speech.playTestAnnouncement();
    expect(synthesis.speak).toHaveBeenCalledOnce();
    expect(synthesis.spoken[0].lang).toBe('zh-CN');
    const loaded = voice('zh-CN');
    synthesis.voices = [loaded];
    synthesis.dispatchEvent(new Event('voiceschanged'));
    await flushPromises();
    expect(synthesis.spoken[0].voice).toBe(loaded);
    synthesis.spoken[0].onend?.();
    context.endChime();
    await expect(result).resolves.toEqual({ voice: true, chime: true });
    expect(synthesis.removeEventListener).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not require Web Audio support for successful speech', async () => {
    vi.stubGlobal('window', { speechSynthesis: synthesis });
    const result = speech.playTestAnnouncement();
    expect(synthesis.speak).toHaveBeenCalledOnce();
    synthesis.spoken[0].onend?.();
    await expect(result).resolves.toEqual({ voice: true, chime: false });
  });

  it('reports chime-only playback instead of falsely claiming speech is enabled', async () => {
    vi.stubGlobal('window', { AudioContext: class { constructor() { return context; } } });
    const result = speech.playTestAnnouncement();
    await flushPromises();
    context.endChime();
    await expect(result).resolves.toEqual({ voice: false, chime: true, voiceError: 'unsupported' });
  });

  it('keeps a successful speech result when Web Audio activation rejects', async () => {
    context.state = 'suspended';
    context.resume.mockRejectedValue(new Error('not allowed'));
    const result = speech.playTestAnnouncement();
    synthesis.spoken[0].onend?.();
    await expect(result).resolves.toEqual({ voice: true, chime: false });
  });

  it('waits for speech completion, not merely speak() accepting the utterance', async () => {
    const result = speech.playTestAnnouncement();
    let settled = false;
    void result.then(() => { settled = true; });
    await flushPromises();
    context.endChime();
    await flushPromises();
    expect(settled).toBe(false);
    synthesis.spoken[0].onerror?.();
    await expect(result).resolves.toEqual({ voice: false, chime: true, voiceError: 'failed' });
  });

  it('retries an initially unavailable voice once it loads without deferring the gesture submission', async () => {
    synthesis.voices = [];
    const result = speech.playTestAnnouncement();
    expect(synthesis.speak).toHaveBeenCalledOnce();
    synthesis.spoken[0].onerror?.({ error: 'voice-unavailable' });
    await flushPromises();
    const loaded = voice('zh-CN');
    synthesis.voices = [loaded];
    synthesis.dispatchEvent(new Event('voiceschanged'));
    await flushPromises();
    expect(synthesis.speak).toHaveBeenCalledTimes(2);
    expect(synthesis.spoken[1].voice).toBe(loaded);
    synthesis.spoken[1].onend?.();
    context.endChime();
    await expect(result).resolves.toEqual({ voice: true, chime: true });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not retry a denied gesture or mistake an empty voice list for missing Chinese speech', async () => {
    synthesis.voices = [];
    const result = speech.playTestAnnouncement();
    synthesis.spoken[0].onerror?.({ error: 'not-allowed' });
    await flushPromises();
    context.endChime();
    await expect(result).resolves.toEqual({ voice: false, chime: true, voiceError: 'not-allowed' });
    expect(synthesis.speak).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('also holds already-pending callouts behind the synchronous gesture test', async () => {
    const next = speech.announceCallout(announcement(), { playChime: false });
    const test = speech.playTestAnnouncement();
    await flushPromises();
    expect(synthesis.speak).toHaveBeenCalledOnce();
    synthesis.spoken[0].onend?.();
    context.endChime();
    await test;
    await flushPromises();
    expect(synthesis.speak).toHaveBeenCalledTimes(2);
    synthesis.spoken[1].onend?.();
    await expect(next).resolves.toEqual({ voice: true, chime: false });
  });

  it('keeps later callouts behind the click test until it actually completes', async () => {
    const test = speech.playTestAnnouncement();
    const next = speech.announceCallout(announcement(), { playChime: false });
    await flushPromises();
    expect(synthesis.speak).toHaveBeenCalledOnce();
    synthesis.spoken[0].onend?.();
    context.endChime();
    await test;
    await flushPromises();
    expect(synthesis.speak).toHaveBeenCalledTimes(2);
    synthesis.spoken[1].onend?.();
    await expect(next).resolves.toEqual({ voice: true, chime: false });
  });
});

describe('voice availability, recovery and truthful results', () => {
  it('waits for asynchronously loaded voices and removes its listener after they arrive', async () => {
    synthesis.voices = [];
    const outsideListener = vi.fn();
    synthesis.addEventListener('voiceschanged', outsideListener);
    const result = speech.announceCallout(announcement(), { playChime: false });
    await flushPromises();
    expect(synthesis.speak).not.toHaveBeenCalled();
    const loaded = voice('zh-CN');
    synthesis.voices = [voice('en-US'), loaded];
    synthesis.dispatchEvent(new Event('voiceschanged'));
    await flushPromises();
    expect(synthesis.spoken[0].voice).toBe(loaded);
    expect(outsideListener).toHaveBeenCalledOnce();
    synthesis.spoken[0].onend?.();
    await expect(result).resolves.toEqual({ voice: true, chime: false });
    synthesis.dispatchEvent(new Event('voiceschanged'));
    expect(outsideListener).toHaveBeenCalledTimes(2);
    expect(synthesis.removeEventListener).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('also handles delayed voices without a voiceschanged event', async () => {
    synthesis.voices = [];
    const result = speech.announceCallout(announcement(), { playChime: false });
    await flushPromises();
    const loaded = voice('zh_TW');
    synthesis.voices = [loaded];
    await vi.advanceTimersByTimeAsync(100);
    expect(synthesis.spoken[0].voice).toBe(loaded);
    synthesis.spoken[0].onend?.();
    await expect(result).resolves.toEqual({ voice: true, chime: false });
  });

  it('uses zh-CN without blocking indefinitely when no voices ever load', async () => {
    synthesis.voices = [];
    const result = speech.announceCallout(announcement(), { playChime: false });
    await flushPromises();
    await vi.advanceTimersByTimeAsync(1200);
    expect(synthesis.speak).toHaveBeenCalledOnce();
    expect(synthesis.spoken[0].lang).toBe('zh-CN');
    expect(synthesis.spoken[0].voice).toBeNull();
    synthesis.spoken[0].onend?.();
    await expect(result).resolves.toEqual({ voice: true, chime: false });
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    { voices: [voice('en-US'), voice('zh-CN', false), voice('zh_CN')], selected: 2 },
    { voices: [voice('zh-TW'), voice('zh-CN', false)], selected: 1 },
    { voices: [voice('en-US'), voice('zh-HK')], selected: 1 },
  ])('preserves Chinese voice preference: $selected', async ({ voices, selected }) => {
    synthesis.voices = voices;
    const result = speech.announceCallout(announcement(), { playChime: false });
    await flushPromises();
    expect(synthesis.spoken[0].voice).toBe(voices[selected]);
    expect(synthesis.spoken[0]).toMatchObject({ lang: 'zh-CN', rate: 0.95, pitch: 1.03, volume: 1 });
    synthesis.spoken[0].onend?.();
    await expect(result).resolves.toEqual({ voice: true, chime: false });
  });

  it('resumes paused speech independently of Web Audio, including a pause after speak()', async () => {
    synthesis.paused = true;
    synthesis.speak.mockImplementation((utterance) => {
      synthesis.spoken.push(utterance);
      synthesis.paused = true;
    });
    const result = speech.announceCallout(announcement(), { playChime: false });
    await flushPromises();
    expect(synthesis.resume).toHaveBeenCalledTimes(2);
    expect(context.resume).not.toHaveBeenCalled();
    synthesis.spoken[0].onend?.();
    await expect(result).resolves.toEqual({ voice: true, chime: false });
  });

  it.each([
    ['not-allowed', 'not-allowed'],
    ['voice-unavailable', 'voice-unavailable'],
    ['language-unavailable', 'voice-unavailable'],
    ['synthesis-failed', 'failed'],
    ['interrupted', 'failed'],
  ])('returns the native %s failure as %s for the UI', async (error, voiceError) => {
    const result = speech.announceCallout(announcement(), { playChime: false });
    await flushPromises();
    synthesis.spoken[0].onerror?.({ error });
    await expect(result).resolves.toEqual({ voice: false, chime: false, voiceError });
  });

  it('returns failure when native speech throws and continues the serial queue', async () => {
    synthesis.speak.mockImplementationOnce(() => { throw new Error('Speech blocked'); });
    const first = speech.announceCallout(announcement(), { playChime: false });
    const second = speech.announceCallout(announcement({ id: 'call-2', players: ['阿橙'] }), { playChime: false });
    await expect(first).resolves.toEqual({ voice: false, chime: false, voiceError: 'failed' });
    await flushPromises();
    expect(synthesis.spoken).toHaveLength(1);
    expect(synthesis.spoken[0].text).toContain('阿橙');
    synthesis.spoken[0].onend?.();
    await expect(second).resolves.toEqual({ voice: true, chime: false });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not start the next announcement before the current speech ends or fails', async () => {
    const first = speech.announceCallout(announcement(), { playChime: false });
    const second = speech.announceCallout(announcement({ id: 'call-2', players: ['阿橙'] }), { playChime: false });
    await flushPromises();
    expect(synthesis.speak).toHaveBeenCalledOnce();
    synthesis.spoken[0].onerror?.();
    await expect(first).resolves.toEqual({ voice: false, chime: false, voiceError: 'failed' });
    await flushPromises();
    expect(synthesis.speak).toHaveBeenCalledTimes(2);
    synthesis.spoken[1].onend?.();
    await expect(second).resolves.toEqual({ voice: true, chime: false });
  });

  it('returns false on a speech timeout, cancels the stuck native queue and starts the next callout', async () => {
    const first = speech.announceCallout(announcement(), { playChime: false });
    const second = speech.announceCallout(announcement({ id: 'call-2' }), { playChime: false });
    await flushPromises();
    const utterance = synthesis.spoken[0];
    await vi.advanceTimersByTimeAsync(Math.min(60000, Math.max(15000, utterance.text.length * 450)));
    await expect(first).resolves.toEqual({ voice: false, chime: false, voiceError: 'timeout' });
    expect(synthesis.cancel).toHaveBeenCalledOnce();
    expect(utterance.onend).toBeNull();
    expect(synthesis.spoken).toHaveLength(2);
    synthesis.spoken[1].onend?.();
    await expect(second).resolves.toEqual({ voice: true, chime: false });
  });

  it('returns failures rather than throwing when browser speech APIs are absent', async () => {
    vi.stubGlobal('window', {});
    await expect(speech.announceCallout(announcement())).resolves.toEqual({ voice: false, chime: false, voiceError: 'unsupported' });
    vi.stubGlobal('window', undefined);
    await expect(speech.playTestAnnouncement()).resolves.toEqual({ voice: false, chime: false, voiceError: 'unsupported' });
  });

  it('respects disabled speech and chime options', async () => {
    await expect(speech.announceCallout(announcement(), { speakVoice: false, playChime: false }))
      .resolves.toEqual({ voice: false, chime: false });
    expect(synthesis.speak).not.toHaveBeenCalled();
    expect(context.createOscillator).not.toHaveBeenCalled();
  });
});

describe('chime activation and playback results', () => {
  it('reports success only after all three scheduled notes finish', async () => {
    const result = speech.playCalloutChime();
    let settled = false;
    void result.then(() => { settled = true; });
    expect(context.oscillators).toHaveLength(3);
    context.oscillators[0].onended?.();
    context.oscillators[1].onended?.();
    await flushPromises();
    expect(settled).toBe(false);
    context.oscillators[2].onended?.();
    await expect(result).resolves.toBe(true);
    context.oscillators.forEach((oscillator) => expect(oscillator.disconnect).toHaveBeenCalledOnce());
    expect(vi.getTimerCount()).toBe(0);
  });

  it('serially plays the chime before speech, without hiding a speech failure', async () => {
    const result = speech.announceCallout(announcement());
    await flushPromises();
    expect(context.oscillators).toHaveLength(3);
    expect(synthesis.speak).not.toHaveBeenCalled();
    context.endChime();
    await flushPromises();
    synthesis.spoken[0].onerror?.();
    await expect(result).resolves.toEqual({ voice: false, chime: true, voiceError: 'failed' });
  });

  it('does not block speech on a suspended chime context', async () => {
    context.state = 'suspended';
    const result = speech.announceCallout(announcement());
    await flushPromises();
    expect(context.createOscillator).not.toHaveBeenCalled();
    expect(synthesis.speak).toHaveBeenCalledOnce();
    synthesis.spoken[0].onend?.();
    await expect(result).resolves.toEqual({ voice: true, chime: false });
  });

  it('returns false and releases audio nodes if a chime stalls', async () => {
    const result = speech.playCalloutChime();
    await vi.advanceTimersByTimeAsync(2000);
    await expect(result).resolves.toBe(false);
    context.oscillators.forEach((oscillator) => {
      expect(oscillator.stop).toHaveBeenCalledTimes(2);
      expect(oscillator.disconnect).toHaveBeenCalledOnce();
    });
  });

  it('returns false instead of throwing when oscillator creation fails', async () => {
    context.createOscillator.mockImplementationOnce(() => { throw new Error('Audio unavailable'); });
    await expect(speech.playCalloutChime()).resolves.toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('activates Web Audio and reports the actual running state', async () => {
    context.state = 'suspended';
    await expect(speech.unlockAudio()).resolves.toBe(true);
    expect(context.resume).toHaveBeenCalledOnce();
    expect(context.bufferSource.start).toHaveBeenCalledOnce();
    context.bufferSource.onended?.();
    expect(context.bufferSource.disconnect).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not claim audio activation when resume resolves but leaves the context suspended', async () => {
    context.state = 'suspended';
    context.resume.mockResolvedValue(undefined);
    await expect(speech.unlockAudio()).resolves.toBe(false);
    expect(context.bufferSource.start).not.toHaveBeenCalled();
  });

  it('bounds a stalled AudioContext resume while preserving independently successful speech', async () => {
    context.state = 'suspended';
    context.resume.mockImplementation(() => new Promise<void>(() => undefined));
    const result = speech.playTestAnnouncement();
    synthesis.spoken[0].onend?.();
    await vi.advanceTimersByTimeAsync(1500);
    await expect(result).resolves.toEqual({ voice: true, chime: false });
  });

  it('supports the prefixed mobile AudioContext constructor', async () => {
    vi.stubGlobal('window', { webkitAudioContext: class { constructor() { return context; } } });
    await expect(speech.unlockAudio()).resolves.toBe(true);
  });
});
