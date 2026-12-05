import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createInitialSnapshot } from '../../lib/defaults';
import type { CabinetState } from '../../types/queue';
import { CabinetBay } from '../CabinetBay';

const base = createInitialSnapshot();
const game = base.games[0];
const noAction = async () => ({ ok: true });
const playingCabinet: CabinetState = {
  ...base.cabinets[0], status: 'playing', currentEntryId: 'playing-entry',
  currentPlayers: ['Alice', 'Bob'], currentPlayMode: 'duo',
  currentRemark: 'Alice备注 / Bob备注', startedAt: '2026-12-05T08:00:00.000Z',
  currentPlayerRemarks: ['Alice备注', 'Bob备注'], currentPlayerClientTokens: ['alice-device', 'bob-device'],
};
function render(clientToken: string, rememberedNickname = '', isAdmin = false, cabinet = playingCabinet) {
  return renderToStaticMarkup(<CabinetBay game={game} cabinet={cabinet} nextEntry={undefined}
    clientToken={clientToken} rememberedNickname={rememberedNickname} isAdmin={isAdmin}
    onCallNext={noAction} onConfirm={noAction} onDefer={noAction} onFinishPlayer={noAction}
    onFinish={noAction} onFinishAndRequeue={noAction} />);
}

describe('cabinet finish ownership UI', () => {
  it('hides individual finish and group requeue actions from unrelated players', () => {
    const html = render('stranger-device', 'Charlie');
    expect(html).not.toContain('下机不再排队</button>');
    expect(html).not.toContain('结束并回到队尾</button>');
    expect(html).toContain('仅上机玩家本人或管理员');
  });
  it.each(['alice-device', 'bob-device'])('names the one owned player, without changing group renewal permission: %s', (token) => {
    const html = render(token);
    const name = token === 'alice-device' ? 'Alice' : 'Bob';
    const other = name === 'Alice' ? 'Bob' : 'Alice';
    expect(html).toContain(`${name} 下机不再排队</button>`);
    expect(html).not.toContain(`${other} 下机不再排队</button>`);
    expect(html).toContain('结束并回到队尾</button>');
    expect(html).toContain('cabinet-player-finish-row" data-count="1"');
  });
  it('matches the remembered player nickname using the same normalized identity', () => {
    expect(render('new-device', ' ＢＯＢ ')).toContain('Bob 下机不再排队</button>');
  });
  it('allows an unlocked administrator to finish named players or the entire session', () => {
    const html = render('admin-device', 'Charlie', true);
    expect(html).toContain('Alice 下机不再排队</button>');
    expect(html).toContain('Bob 下机不再排队</button>');
    expect(html).toContain('强制整组下机</button>');
    expect(html).toContain('结束并回到队尾</button>');
  });
  it('does not leave the departed player ownership on a surviving Bob session', () => {
    const survivor: CabinetState = { ...playingCabinet, currentPlayers: ['Bob'],
      currentPlayerRemarks: ['Bob备注'], currentPlayerClientTokens: ['bob-device'], currentRemark: 'Bob备注' };
    expect(render('alice-device', 'Alice', false, survivor)).not.toContain('Bob 下机不再排队</button>');
    const bob = render('bob-device', 'Bob', false, survivor);
    expect(bob).toContain('Bob 下机不再排队</button>');
    expect(bob).toContain('结束并回到队尾</button>');
    expect(bob).toContain('结束当前玩家的游玩，并回到队尾继续排队');
  });
  it('preserves nickname/admin recovery for a legacy session with no tokens', () => {
    const legacy = { ...playingCabinet, currentPlayerClientTokens: undefined };
    expect(render('stranger', '', false, legacy)).not.toContain('下机不再排队</button>');
    expect(render('new-device', 'Alice', false, legacy)).toContain('Alice 下机不再排队</button>');
    expect(render('admin', '', true, legacy)).toContain('强制整组下机</button>');
  });
  it('distinguishes both names when one device owns the pair instead of repeating only-me labels', () => {
    const shared = { ...playingCabinet, currentPlayerClientTokens: ['shared-device', 'shared-device'] };
    const html = render('shared-device', 'Alice', false, shared);
    expect(html).toContain('Alice 下机不再排队</button>');
    expect(html).toContain('Bob 下机不再排队</button>');
    expect(html).not.toContain('仅我下机');
    expect(html).toContain('cabinet-player-finish-row" data-count="2"');
  });
  it('places the full-width primary renewal before the separate named departure row', () => {
    const html = render('admin-device', '', true);
    expect(html).toContain('cabinet-actions cabinet-finish-actions');
    expect(html).toContain('btn btn-game cabinet-requeue-action');
    expect(html.indexOf('cabinet-requeue-action')).toBeLessThan(html.indexOf('cabinet-player-finish-row'));
    expect(html).toContain('role="group" aria-label="个人下机，不再排队"');
  });
});
