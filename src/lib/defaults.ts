import type {
  ArcadeSnapshot,
  CabinetState,
  GameConfig,
  PlayMode,
  QueueEntry,
  RoomSettings,
} from '../types/queue';

export const DEFAULT_GAMES: GameConfig[] = [
  {
    id: 'maimai',
    name: '舞萌 maimai DX',
    shortName: 'MAIMAI DX',
    subtitle: '双台合并队列 · 支持双人拼机 / 单人备注',
    iconType: 'maimai',
    accentColor: '#0B67C2',
    cabinetCount: 2,
    supportsDuo: true,
    requireSoloRemark: true,
    sortOrder: 1,
  },
  {
    id: 'chunithm',
    name: '中二节奏 CHUNITHM',
    shortName: 'CHUNITHM',
    subtitle: '单人排卡 · 1台机位',
    iconType: 'chunithm',
    accentColor: '#965900',
    cabinetCount: 1,
    supportsDuo: false,
    requireSoloRemark: false,
    sortOrder: 2,
  },
  {
    id: 'ongeki',
    name: '音击 O.N.G.E.K.I.',
    shortName: 'O.N.G.E.K.I.',
    subtitle: '单人排卡 · 1台机位',
    iconType: 'ongeki',
    accentColor: '#C41E4C',
    cabinetCount: 1,
    supportsDuo: false,
    requireSoloRemark: false,
    sortOrder: 3,
  },
  {
    id: 'sdvx',
    name: 'SOUND VOLTEX',
    shortName: 'SDVX',
    subtitle: '单人排卡 · 1台机位',
    iconType: 'sdvx',
    accentColor: '#5632D6',
    cabinetCount: 1,
    supportsDuo: false,
    requireSoloRemark: false,
    sortOrder: 4,
  },
];

export const DEFAULT_SETTINGS: RoomSettings = {
  roomName: '音游机房排卡板',
  adminPasscode: '1234',
  voiceEnabledByDefault: true,
};

export const GAME_COLOR_PRESETS: { name: string; hex: string }[] = [
  { name: '舞萌蓝', hex: '#0B67C2' },
  { name: '中二琥珀', hex: '#965900' },
  { name: '音击绯红', hex: '#C41E4C' },
  { name: '电压紫', hex: '#5632D6' },
  { name: '青绿', hex: '#007A60' },
  { name: '橙褐', hex: '#B44D00' },
  { name: '玫红', hex: '#A61E6A' },
  { name: '石墨', hex: '#475569' },
];

let fallbackSequence = 0;

export function createId(prefix = 'id'): string {
  const cryptoProvider = globalThis.crypto;
  if (typeof cryptoProvider?.randomUUID === 'function') {
    return `${prefix}_${cryptoProvider.randomUUID()}`;
  }
  fallbackSequence += 1;
  return `${prefix}_${Date.now().toString(36)}_${fallbackSequence.toString(36)}_${Math.random().toString(36).slice(2)}`;
}

export function createCabinetsForGame(game: GameConfig): CabinetState[] {
  return Array.from({ length: game.cabinetCount }, (_, index) => ({
    id: `${game.id}-cabinet-${index + 1}`,
    gameId: game.id,
    cabinetNumber: index + 1,
    label: `${index + 1}号机`,
    status: 'idle',
    currentEntryId: null,
    currentPlayers: [],
    currentPlayMode: null,
    currentRemark: '',
    startedAt: null,
  }));
}

export function createInitialSnapshot(): ArcadeSnapshot {
  const games = DEFAULT_GAMES.map((game) => ({ ...game }));
  return {
    games,
    cabinets: games.flatMap(createCabinetsForGame),
    queue: [],
    announcements: [],
    settings: { ...DEFAULT_SETTINGS },
    updatedAt: new Date().toISOString(),
  };
}

export function createDemoSnapshot(clientToken: string): ArcadeSnapshot {
  const snapshot = createInitialSnapshot();
  const now = Date.now();
  const isoMinutesAgo = (minutes: number) => new Date(now - minutes * 60_000).toISOString();

  const seat = (
    gameId: string,
    cabinetNumber: number,
    players: string[],
    playMode: PlayMode,
    remark: string,
    minutesAgo: number,
  ) => {
    const cabinet = snapshot.cabinets.find(
      (item) => item.gameId === gameId && item.cabinetNumber === cabinetNumber,
    );
    if (!cabinet) return;
    Object.assign(cabinet, {
      status: 'playing',
      currentEntryId: createId('entry'),
      currentPlayers: [...players],
      currentPlayMode: playMode,
      currentRemark: remark,
      startedAt: isoMinutesAgo(minutesAgo),
    });
  };

  const wait = (
    gameId: string,
    players: string[],
    playMode: PlayMode,
    remark: string,
    position: number,
    minutesAgo: number,
    owner = createId('demo-client'),
    seekingPair = false,
  ) => {
    const entry: QueueEntry = {
      id: createId('entry'),
      gameId,
      players: [...players],
      playMode,
      seekingPair,
      remark,
      position,
      deferredCount: 0,
      createdAt: isoMinutesAgo(minutesAgo),
      clientToken: owner,
    };
    snapshot.queue.push(entry);
  };

  seat('maimai', 1, ['小熊', '阿橙'], 'duo', '一起练新曲', 4);
  seat('maimai', 2, ['星野'], 'solo', '单刷冲段', 2);
  wait('maimai', ['奶茶', '咕咕'], 'duo', '欢迎一起打歌', 1, 8, clientToken, false);
  wait('maimai', ['小雨'], 'solo', '单刷录手元', 2, 5, clientToken, false);
  wait('maimai', ['阿白', '咪咪'], 'duo', '', 3, 3, clientToken, false);
  wait('maimai', ['雪梨', '团子'], 'duo', '', 4, 1, createId('demo-client'), false);

  seat('chunithm', 1, ['柚子'], 'solo', '', 3);
  wait('chunithm', ['青空'], 'solo', '练习新谱', 1, 2);
  seat('ongeki', 1, ['铃音'], 'solo', '', 2);
  wait('ongeki', ['小葵'], 'solo', '', 1, 1);
  seat('sdvx', 1, ['凛'], 'solo', '练习旋钮', 5);
  wait('sdvx', ['夜航'], 'solo', '', 1, 3);

  snapshot.updatedAt = new Date(now).toISOString();
  return snapshot;
}
