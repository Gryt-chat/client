import type { CardProfile } from "../lib/memberCard/cardStyle";

export type UserStatus = 'online' | 'in_voice' | 'afk' | 'offline';

export type Client = {
  serverUserId?: string;
  nickname: string;
  /** What they say they are doing. Absent when they have not said. */
  activity?: string;
  isMuted: boolean;
  isDeafened: boolean;
  isServerMuted?: boolean;
  isServerDeafened?: boolean;
  color: string;
  streamID: string;
  hasJoinedChannel: boolean;
  voiceChannelId?: string;
  isConnectedToVoice?: boolean;
  isAFK: boolean;
  cameraEnabled?: boolean;
  cameraStreamID?: string;
  screenShareEnabled?: boolean;
  screenShareVideoStreamID?: string;
  screenShareAudioStreamID?: string;
  /** Every shared window; the first is also in the two fields above (GRYT-1905). */
  screenShares?: { videoStreamID: string; audioStreamID: string; name?: string }[];
  status?: UserStatus;
  lastSeen?: Date;
  /** Someone in a bridged Discord voice channel, not a member here: their Discord name and picture. */
  discord?: { name: string; avatarId: string | null };
};

export type Clients = { [id: string]: Client };

/**
 * What one server holds for you: your profile as other members there see it.
 * Written out inline in four files, three of which had already disagreed.
 */
export type ServerProfile = {
  nickname: string;
  avatarFileId: string | null;
  avatarUrl: string | null;
  /** The designed look, or null for an uploaded picture or the seeded owl. */
  avatarWorn: string | null;
  /** The avatar is a converted video, and `avatarUrl` is its still. */
  avatarVideo?: boolean;
  /** Your card as this server holds it. Absent from a server older than cards. */
  card?: CardProfile;
};
