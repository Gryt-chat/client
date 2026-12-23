export type ForumTag = {
  id: string;
  name: string;
  emoji?: string | null;
  color?: string | null;
};

/** Checked by the server; an older server sends none. Mirrors `utils/channelPoster.ts` there. */
export type ChannelPoster = {
  layout: "classic" | "centred" | "quiet";
  fill?: "solid" | "gradient";
  c1?: string;
  c2?: string;
  angle?: number;
  pattern?: string;
};

export type Channel = {
  name: string;
  type: "text" | "voice";
  id: string;
  /** What the channel is for, shown under its name. Absent when nobody wrote one. */
  description?: string;
  clients?: string[];
  requirePushToTalk?: boolean;
  disableRnnoise?: boolean;
  maxBitrate?: number | null;
  eSportsMode?: boolean;
  textInVoice?: boolean;
  /** A forum-layout text channel shows a list of topics instead of a chat stream. Absent means chat. GRYT-981. */
  layout?: "chat" | "forum";
  /** An automated channel: only bots and the system may post. People read only. GRYT-982. */
  automated?: boolean;
  /** What a member hears here until they set the channel themselves. Absent on an older server. GRYT-1302. */
  defaultNotificationLevel?: "all" | "mentions" | "none";
  /** A forum channel's tag palette. GRYT-981 Stage 3. */
  forumTags?: ForumTag[];
  /** Drawn at the start of the channel's history. */
  poster?: ChannelPoster | null;
  /** `#rrggbb`, tinting the channel's icon and header. */
  color?: string | null;
  /**
   * Which permission scope decides what each role may do here, or null when the
   * channel has no opinion. For the editor — an unreadable channel is not sent.
   */
  permissionScopeId?: string | null;
  /**
   * Whether this member may post here, resolved by the server. Absent is not
   * false: an unknown answer means "try", or every older server looks read-only.
   */
  canSend?: boolean;
  /**
   * Whether this member may enter this voice channel. Visibility and entry are
   * different questions, so a room can be visible and shut. Absent reads as yes.
   */
  canJoin?: boolean;
  /**
   * The channel permissions this member holds here, resolved by the server. A
   * channel permission missing from it is a no. Absent on an older server.
   */
  myPermissions?: string[];
};

export type SidebarItemKind = "channel" | "separator" | "spacer" | "folder";

export type SidebarItem = {
  id: string;
  kind: SidebarItemKind;
  position?: number;
  // For kind="channel"
  channelId?: string | null;
  // For kind="spacer"
  spacerHeight?: number | null;
  // For kind="separator" and kind="folder"
  label?: string | null;
  /**
   * The folder this channel sits in, or absent for the top level. Only a channel
   * ever has one, so a folder inside a folder never comes back.
   */
  parentItemId?: string | null;
};

/**
 * One line of a reorder. A bare id means "this position, whatever folder it is
 * in"; the object form is for a drag that changed the folder as well.
 */
export type SidebarReorderEntry = string | { itemId: string; parentItemId: string | null };

export type serverDetails = {
  sidebar_items?: SidebarItem[];
  channels: Channel[];
  sfu_host: string;
  sfu_hosts?: string[];
  stun_hosts: string[];
  voice_capacity_max?: number | null;
  clients?: Record<string, unknown>;
  server_info?: {
    /** Where it answers from anywhere, when the operator set one (GRYT-2007). */
    public_host?: string;
    server_id?: string;
    name?: string;
    description?: string;
    icon_url?: string | null;
    is_owner?: boolean;
    /**
     * A role id. A server defines its own, so anything showing a role looks it up
     * in `roles` and anything gating on one reads `permissions`.
     */
    role?: string;
    /** Every role this member holds. Absent on an older server, which sent only `role`. */
    role_ids?: string[];
    /**
     * What this client may do here, as the server sees it. Advisory — all of it is
     * enforced server-side, and this only stops the UI offering a refusal.
     */
    permissions?: string[];
    /**
     * Every permission the *server* knows about, which is not this build's list.
     * Without it, an absence in `permissions` is a denial or an unknown word.
     */
    permission_catalogue?: string[];
    /** Every role this server has defined, for colouring and labelling people. */
    roles?: {
      id: string;
      name: string;
      color: string | null;
      rank: number;
      permissions: string[];
      isSystem: boolean;
      /** Anyone can mention this role. Absent on an older server. */
      mentionable?: boolean;
    }[];
    max_members?: number;
    voice_enabled?: boolean;
    avatar_max_bytes?: number | null;
    upload_max_bytes?: number | null;
    /** Uploads are checked in the image worker's sandbox first. Absent on an older server. */
    uploads_checked?: boolean;
    /** Takes polls (GRYT-1732). Older servers leave it out. */
    polls?: boolean;
    /** Has the Discord bridge routes, so the owner gets the Discord tab. */
    discord_bridge?: boolean;
    /** Whether the owner still gets the Discord offer: nothing linked and no messages yet. */
    discord_offer?: boolean;
    /** The bridge bot is in its Discord server, so Link Discord can work. */
    discord_live?: boolean;
    /** Video avatars and banners are taken here: the host can and the owner allows it. */
    video_profiles?: boolean;
    /** Messages here may show other Gryt servers' custom emoji. */
    external_emojis?: boolean;
    /** A Gryt Cloud plan's video ceiling; null or absent is none. */
    video_max?: { maxHeight: number; maxFps: number; maxKbps: number } | null;
    /** "read_only" or "paused" on a Gryt Cloud server whose payment failed. */
    plan_mode?: "active" | "read_only" | "paused";
    /** When a failed Gryt Cloud payment makes it read-only, pauses it and deletes it (ms). Absent until the server reports them. */
    plan_read_only_at?: number;
    plan_paused_at?: number;
    plan_deleted_at?: number;
    version?: string;
    /** "rust" on the Rust server, whose versions are its own. Absent on this one. */
    engine?: string;
    /**
     * Every plugin this server is running, and what each may do. All of them — an
     * operator cannot keep one off the list. Absent from a server too old to say.
     */
    plugins?: {
      id: string;
      name?: string;
      author?: string;
      description?: string;
      homepage?: string;
      capabilities?: string[];
    }[];
    /** Whether folders carry permissions their channels follow. Absent on an older server. */
    folder_permissions?: boolean;
  };
  error?: string;
  message?: string;
};

export type serverDetailsList = {
  [host: string]: serverDetails;
};

export type Server = {
  host: string;
  name: string;
  token?: string;
  serverId?: string;
  /**
   * When a request to join was made, for a server that admits by approval. Present
   * means outstanding; a timestamp so the entry can say how long (GRYT-289).
   */
  approvalRequestedAt?: number;
  /** The server's public address, remembered for when this one doesn't answer (GRYT-2007). */
  publicHost?: string;
};

export type Servers = {
  [host: string]: Server;
};
