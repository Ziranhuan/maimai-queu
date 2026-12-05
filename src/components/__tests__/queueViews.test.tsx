import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createInitialSnapshot } from '../../lib/defaults';
import { getNextCabinetEntry } from '../../lib/queueEngine';
import type { AnnouncementEvent, ArcadeSnapshot, CabinetState, QueueEntry } from '../../types/queue';
import { BigScreenView } from '../BigScreenView';
import { AwayPlayerChoices, CabinetBay } from '../CabinetBay';
import { QueueRail } from '../QueueRail';

const noAction = async () => ({ ok: true });
const noChange = () => undefined;
const game = createInitialSnapshot().games.find((item) => item.id === 'maimai')!;

function entry(index: number): QueueEntry {
  return {
    id: `entry-${index}`, gameId: game.id, players: [`玩家${index}`], playMode: 'solo',
    remark: '单刷录手元', position: index, deferredCount: 0,
    createdAt: '2026-12-05T07:00:00.000Z', clientToken: `owner-${index}`,
  };
}

function cabinet(index: number, status: CabinetState['status'] = 'idle', queueEntry?: QueueEntry): CabinetState {
  return {
    id: `cabinet-${index}`, gameId: game.id, cabinetNumber: index, label: `${index}号机`, status,
    currentEntryId: queueEntry?.id ?? null, currentPlayers: queueEntry?.players ?? [],
    currentPlayMode: queueEntry?.playMode ?? null, currentRemark: queueEntry?.remark ?? '',
    startedAt: status === 'playing' ? '2026-12-05T07:00:00.000Z' : null,
  };
}

function snapshot(cabinets: CabinetState[], queue: QueueEntry[]): ArcadeSnapshot {
  return { ...createInitialSnapshot(), games: [game], cabinets, queue };
}

function rail(state: ArcadeSnapshot, actor: { clientToken?: string; nickname?: string; isAdmin?: boolean } = {}): string {
  return renderToStaticMarkup(
    <QueueRail game={game} entries={state.queue} cabinets={state.cabinets}
      clientToken={actor.clientToken ?? "visitor"} rememberedNickname={actor.nickname ?? ""} isAdmin={actor.isAdmin ?? false}
      onSeatEntry={noAction} onDefer={noAction} onResume={noAction} onMove={noChange} onRemove={noChange}
      onLeaveDuoPlayer={noChange} onJoinSeekingPair={noAction} onConvertSoloToSeeking={noChange}
      onUpdateEntry={noAction} onClearGameQueue={noChange} />,
  );
}

function board(state: ArcadeSnapshot, announcement: AnnouncementEvent | null = null): string {
  return renderToStaticMarkup(
    <BigScreenView snapshot={state} syncStatus={{ mode: 'local', state: 'idle' }} isDemoData={false}
      latestAnnouncement={announcement} onDismissAnnouncement={noChange} onExit={noChange} onOpenQr={noChange} />,
  );
}

function count(html: string, text: string): number {
  return html.split(text).length - 1;
}

afterEach(() => vi.useRealTimers());

describe('NEXT confirmation queue rendering', () => {
  it('uses each calling entry’s bound cabinet and leaves subsequent entries WAIT when all cabinets are busy', () => {
    const entries = [entry(1), entry(2), entry(3)];
    const state = snapshot([cabinet(1, 'calling', entries[1]), cabinet(2, 'calling', entries[0])], entries);
    const html = rail(state);
    expect(count(html, '>NEXT</span>')).toBe(2);
    expect(count(html, '确认上机</button>')).toBe(2);
    expect(html).toContain('待确认 · 2号机');
    expect(html).toContain('待确认 · 1号机');
    expect(html).toContain('确认 玩家1 已到场，在 2号机 上机并开始计时');
    expect(html).toContain('确认 玩家2 已到场，在 1号机 上机并开始计时');
    expect(count(html, '>WAIT</span>')).toBe(1);
  });

  it('offers the first unbound entry the idle cabinet, without reassigning the calling entry', () => {
    const entries = [entry(1), entry(2), entry(3)];
    const state = snapshot([cabinet(1), cabinet(2, 'calling', entries[0])], entries);
    const html = rail(state);
    expect(html).toContain('确认 玩家1 已到场，在 2号机 上机并开始计时');
    expect(html).toContain('确认 玩家2 已到场，在 1号机 上机并开始计时');
    expect(html).not.toContain('确认 玩家3 已到场');
    expect(count(html, '>NEXT</span>')).toBe(2);
  });

  it('does not label unbound waiting entries NEXT when all cabinets are playing', () => {
    const html = rail(snapshot([cabinet(1, 'playing', entry(8)), cabinet(2, 'playing', entry(9))], [entry(1)]));
    expect(html).toContain('>WAIT</span>');
    expect(html).not.toContain('>NEXT</span>');
    expect(html).not.toContain('确认上机</button>');
  });

  it('keeps defer available for a sole calling entry and the queue tail', () => {
    const last = entry(1);
    const html = rail(snapshot([cabinet(1, 'calling', last)], [last]));
    expect(html).toContain('暂离</button>');
    expect(html).toContain('手动回来前不再叫号');
    expect(count(rail(snapshot([cabinet(1)], [entry(1), entry(2)])), '暂离</button>')).toBe(2);
  });
});

describe('cabinet and TV calling states', () => {
  it('shows the calling player, explicit confirmation, and no playing timer', () => {
    const queued = entry(1);
    const state = snapshot([cabinet(1, 'calling', queued)], [queued]);
    const html = renderToStaticMarkup(
      <CabinetBay game={game} cabinet={state.cabinets[0]} nextEntry={getNextCabinetEntry(state, 'cabinet-1')}
        isAdmin={false} clientToken="visitor" rememberedNickname="" onCallNext={noAction} onConfirm={noAction} onDefer={noAction}
        onFinishPlayer={noAction} onFinish={noAction} onFinishAndRequeue={noAction} />,
    );
    expect(html).toContain('NEXT · 待确认');
    expect(html).toContain('玩家1');
    expect(html).toContain('确认后才开始计时');
    expect(html).toContain('确认上机</button>');
    expect(html).not.toContain('已上机');
    expect(html).not.toContain('结束下机');
  });

  it('renders two distinct bound players in TV cells and two NEXT rows, not the following WAIT entry', () => {
    const entries = [entry(1), entry(2), entry(3)];
    const html = board(snapshot([cabinet(1, 'calling', entries[0]), cabinet(2, 'calling', entries[1])], entries));
    expect(html).toContain('class="tv-player-big">玩家1</div>');
    expect(html).toContain('class="tv-player-big">玩家2</div>');
    expect(count(html, 'class="tv-queue-list-row" data-next="true"')).toBe(2);
    expect(count(html, 'class="tv-queue-list-row" data-next="false"')).toBe(1);
    expect(html).toContain('待确认 · 1号机');
    expect(html).toContain('待确认 · 2号机');
    expect(html).not.toContain('空闲可上机');
  });

  it('previews an unbound queue head only once across two idle TV cabinets', () => {
    const html = board(snapshot([cabinet(1), cabinet(2)], [entry(1)]));
    expect(count(html, '下一组准备：玩家1')).toBe(1);
    expect(html).toContain('空闲待机');
    expect(count(html, 'class="tv-queue-list-row" data-next="true"')).toBe(1);
  });

  it('only displays TV elapsed time for playing cabinets, never calling cabinets', () => {
    vi.useFakeTimers().setSystemTime(new Date('2026-12-05T07:05:00.000Z'));
    const pending = cabinet(1, 'calling', entry(1));
    pending.startedAt = '2026-12-05T07:00:00.000Z'; // Defensive rendering of an old/stale timestamp.
    const html = board(snapshot([pending, cabinet(2, 'playing', entry(2))], [entry(1)]));
    const cabinetHtml = html.slice(html.indexOf('class="tv-cab-cell"'));
    expect(count(cabinetHtml, '05:00')).toBe(1);
    expect(html).toContain('确认后开始计时');
  });

  it('keeps voice off until a successful explicit test, even with the default preference enabled', () => {
    const state = snapshot([cabinet(1)], []);
    state.settings.voiceEnabledByDefault = true;
    const html = board(state);
    expect(html).toContain('data-active="false"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('开启语音播报');
    expect(html).toContain('中文语音成功后才会自动播报');
    expect(html).not.toContain('语音播报已开');
  });

  it('distinguishes pending confirmation from confirmed play in the callout banner', () => {
    const event: AnnouncementEvent = {
      id: 'callout', gameId: game.id, gameName: game.name, cabinetLabel: '1号机',
      players: ['玩家1'], playMode: 'solo', remark: '', phase: 'calling',
      createdAt: '2026-12-05T07:00:00.000Z',
    };
    const state = snapshot([cabinet(1)], []);
    expect(board(state, event)).toContain('到场后确认上机');
    expect(board(state, event)).not.toContain('已确认在');
    expect(board(state, { ...event, phase: 'playing' })).toContain('已确认在');
  });
});

function dock(cab: CabinetState, actor: { clientToken?: string; nickname?: string; isAdmin?: boolean } = {}): string {
  return renderToStaticMarkup(<CabinetBay game={game} cabinet={cab} nextEntry={undefined}
    clientToken={actor.clientToken ?? 'visitor'} rememberedNickname={actor.nickname ?? ''} isAdmin={actor.isAdmin ?? false}
    onCallNext={noAction} onConfirm={noAction} onDefer={noAction} onFinishPlayer={noAction}
    onFinish={noAction} onFinishAndRequeue={noAction} />);
}

function duoEntry(): QueueEntry {
  return { ...entry(1), players: ['A', 'B'], playerClientTokens: ['token-a', 'token-b'], playMode: 'duo', keepTogether: true };
}

describe('personal away state', () => {
  it('excludes away records from NEXT and eligible counts, but preserves their original position', () => {
    const absent = { ...entry(1), away: true };
    const html = rail(snapshot([cabinet(1)], [absent, entry(2)]));
    expect(html).toContain('1 组等待');
    expect(html).toContain('1 人暂离');
    expect(html).toContain('确认 玩家2 已到场');
    expect(html).not.toContain('确认 玩家1 已到场');
    const awayHtml = html.slice(html.indexOf('class="rail-away-section"'));
    expect(awayHtml).toContain('#01');
    expect(awayHtml).toContain('暂离 · 不叫号 · 保留原顺位');
    expect(awayHtml).not.toContain('>NEXT</span>');
    expect(awayHtml).not.toContain('确认上机');
    expect(awayHtml).not.toContain('一键拼机');
    expect(awayHtml).not.toContain('改拼机');
    expect(awayHtml).not.toContain('暂离</button>');
  });

  it('only shows the recovery button to the recorded device, nickname owner, or admin', () => {
    const absent = { ...entry(1), away: true, playerClientTokens: ['owner-1'] };
    const state = snapshot([cabinet(1)], [absent]);
    expect(rail(state)).not.toContain('我回来了</button>');
    expect(rail(state, { clientToken: 'owner-1' })).toContain('我回来了</button>');
    expect(rail(state, { nickname: '玩家1' })).toContain('我回来了</button>');
    expect(rail(state, { isAdmin: true })).toContain('我回来了</button>');
  });

  it('explicitly explains the all-away state instead of calling any absent player', () => {
    const state = snapshot([cabinet(1), cabinet(2)], [{ ...entry(1), away: true }, { ...entry(2), away: true }]);
    const html = rail(state);
    expect(html).toContain('当前玩家全部暂离');
    expect(html).toContain('0 组等待');
    expect(html).toContain('2 人暂离');
    expect(html).not.toContain('>NEXT</span>');
    const tv = board(state);
    expect(tv).toContain('当前玩家全部暂离，手动回来前不叫号');
    expect(tv).not.toContain('class="tv-queue-list-row"');
    expect(tv).not.toContain('下一组准备：');
  });

  it('provides inline per-player and both-player choices, with pending buttons disabled', () => {
    const html = renderToStaticMarkup(<AwayPlayerChoices players={['A', 'B']} busy={false} onSelect={noChange} onCancel={noChange} />);
    expect(html).toContain('仅 A 暂离');
    expect(html).toContain('仅 B 暂离');
    expect(html).toContain('两人一起暂离');
    expect(html).toContain('role="region"');
    expect(html).not.toContain('role="dialog"');
    const busy = renderToStaticMarkup(<AwayPlayerChoices players={['A', 'B']} busy={true} onSelect={noChange} onCancel={noChange} />);
    expect(count(busy, 'disabled=""')).toBe(4);
  });

  it('makes the duo queue action an expandable choice rather than an immediate group-away operation', () => {
    const queued = duoEntry();
    const html = rail(snapshot([cabinet(1, 'calling', queued)], [queued]));
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('留下的人按原顺位自动拼机');
  });

  it('keeps the TV ready queue separate from the compact away list', () => {
    const html = board(snapshot([cabinet(1)], [{ ...entry(1), away: true }, entry(2)]));
    expect(html).toContain('1 组等待 · 1 人暂离');
    expect(html).toContain('下一组准备：玩家2');
    expect(html).not.toContain('下一组准备：玩家1');
    expect(count(html, 'class="tv-queue-list-row"')).toBe(1);
    expect(html).toContain('1 人暂离 · 不叫号 · 保留原顺位');
  });
});

describe('per-player finish and together requeue', () => {
  it('lets A end only A, while either member can return the pair to the queue tail', () => {
    const cab = cabinet(1, 'playing', duoEntry());
    cab.currentPlayerClientTokens = ['token-a', 'token-b'];
    const a = dock(cab, { clientToken: 'token-a', nickname: 'A' });
    const b = dock(cab, { clientToken: 'token-b', nickname: 'B' });
    expect(count(a, 'A 下机不再排队</button>')).toBe(1);
    expect(a).toContain('title="A 下机不再排队；搭档继续原计时"');
    expect(a).not.toContain('B 下机不再排队</button>');
    expect(a).toContain('结束并回到队尾</button>');
    expect(b).toContain('结束并回到队尾</button>');
    expect(b).toContain('title="B 下机不再排队；搭档继续原计时"');
    expect(a).not.toContain('强制整组下机');
  });

  it('shows administrators both named player actions and an explicit force-whole-group action', () => {
    const html = dock(cabinet(1, 'playing', duoEntry()), { isAdmin: true });
    expect(html).toContain('A 下机不再排队</button>');
    expect(html).toContain('B 下机不再排队</button>');
    expect(html).toContain('强制整组下机');
  });

  it('uses the actual remaining player count even when the cabinet retains original duo mode', () => {
    const cab = cabinet(1, 'playing', duoEntry());
    cab.currentPlayers = ['B'];
    cab.currentPlayerClientTokens = ['token-b'];
    const html = dock(cab, { clientToken: 'token-b', nickname: 'B' });
    expect(html).toContain('1P 单人游玩');
    expect(html).not.toContain('2P 双人拼机');
    expect(html).toContain('结束并回到队尾</button>');
    expect(html).toContain('结束当前玩家的游玩，并回到队尾继续排队');
    expect(html).toContain('B 下机不再排队</button>');
    const tv = board(snapshot([cab], []));
    expect(tv).toContain('1P 单人');
    expect(tv).not.toContain('2P 双人');
  });

  it('does not expose player-ending or together-requeue controls to unrelated visitors', () => {
    const cab = cabinet(1, 'playing', duoEntry());
    cab.currentPlayerClientTokens = ['token-a', 'token-b'];
    const html = dock(cab);
    expect(html).not.toContain('下机不再排队</button>');
    expect(html).not.toContain('结束并回到队尾</button>');
    expect(html).not.toContain('强制整组下机');
    expect(html).toContain('仅上机玩家本人或管理员');
  });
});
