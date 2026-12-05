export type GameIconType = 'maimai' | 'chunithm' | 'ongeki' | 'sdvx' | 'generic';
export type PlayMode = 'solo' | 'duo';

export interface GameConfig {
  id: string;
  name: string;
  shortName: string;
  subtitle: string;
  iconType: GameIconType;
  accentColor: string;
  cabinetCount: number;
  supportsDuo: boolean;
  requireSoloRemark: boolean;
  sortOrder: number;
}

export interface CabinetState {
  id: string;
  gameId: string;
  cabinetNumber: number;
  label: string;
  status: 'idle' | 'calling' | 'playing';
  currentEntryId: string | null;
  currentPlayers: string[];
  currentPlayMode: PlayMode | null;
  currentRemark: string;
  currentPlayerRemarks?: string[];
  currentPlayerClientTokens?: string[];
  startedAt: string | null;
}

export interface CabinetActor {
  clientToken: string;
  nickname?: string;
  isAdmin?: boolean;
}

export interface QueueEntry {
  id: string;
  gameId: string;
  players: string[];
  playerRemarks?: string[];
  playerClientTokens?: string[];
  playerOrderKeys?: string[];
  away?: boolean;
  keepTogether?: boolean;
  playMode: PlayMode;
  seekingPair?: boolean;
  remark: string;
  position: number;
  deferredCount: number;
  createdAt: string;
  clientToken: string;
}

export interface AnnouncementEvent {
  id: string;
  gameId: string;
  gameName: string;
  cabinetLabel: string;
  phase?: 'calling' | 'playing';
  players: string[];
  playMode: PlayMode;
  remark: string;
  createdAt: string;
}

export interface RoomSettings {
  roomName: string;
  adminPasscode: string;
  voiceEnabledByDefault: boolean;
}

export interface ArcadeSnapshot {
  games: GameConfig[];
  cabinets: CabinetState[];
  queue: QueueEntry[];
  announcements: AnnouncementEvent[];
  settings: RoomSettings;
  updatedAt: string;
}

export interface SupabaseCredentials {
  url: string;
  anonKey: string;
  roomId: string;
}

export interface SyncStatus {
  mode: 'local' | 'supabase';
  state: 'idle' | 'connecting' | 'connected' | 'error';
  errorMessage?: string;
  lastSyncedAt?: string;
}

export interface EnqueueInput {
  playMode: PlayMode;
  seekingPair?: boolean;
  player1: string;
  player2?: string;
  remark?: string;
  playerRemarks?: string[];
}

export interface GameUpsertInput {
  id?: string;
  name: string;
  shortName: string;
  subtitle: string;
  iconType: GameIconType;
  accentColor: string;
  cabinetCount: number;
  supportsDuo: boolean;
  requireSoloRemark: boolean;
}

export type EngineResult<T = ArcadeSnapshot> =
  | { ok: true; snapshot: T; announcement?: AnnouncementEvent; entry?: QueueEntry; message?: string }
  | { ok: false; error: string };
