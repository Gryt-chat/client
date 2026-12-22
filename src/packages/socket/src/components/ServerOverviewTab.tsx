import { Avatar, Button, Select, Switch, TextField } from "@gryt/ui";
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";

import { GeneratedServerIcon, getServerAccessToken, getServerHttpBase } from "@/common";
import { useSettings } from "@/settings";
import type { Channel } from "@/settings/src/types/server";

import { PiCameraFill, PiTrashSimpleFill } from "../../../../lib/icons";
import { useServerPermissions } from "../hooks/usePermissions";
import { ConfirmDialog } from "./ConfirmDialog";

type ProfanityMode = "off" | "flag" | "censor" | "block";

/** Mirrors the server's. Anything else reads as `normal`, as it does there. */
type SpamSensitivity = "low" | "normal" | "high";
type ChatVideoMode = "original" | "balanced" | "small";
const isChatVideoMode = (v: unknown): v is ChatVideoMode => v === "original" || v === "balanced" || v === "small";
function normalizeSpamSensitivity(v: unknown): SpamSensitivity {
  return v === "low" || v === "high" ? v : "normal";
}

/** Mirrors the server's `JoinPolicy`. `approval` exists there as room to grow. */
type JoinPolicy = "invite" | "request" | "open";

function responseError(data: Record<string, unknown>, raw: string, resp: Response): string {
  const said = [data.message, data.error].find((v): v is string => typeof v === "string" && v.trim().length > 0);
  return said ?? (raw.trim() || `HTTP ${resp.status} ${resp.statusText || ""}`.trim());
}

function iconHint(s: { isUploadingIcon: boolean; isClearingIcon: boolean; canEdit: boolean }): string {
  if (s.isUploadingIcon) return "Uploading...";
  if (s.isClearingIcon) return "Clearing...";
  return s.canEdit ? "Click to change icon" : "Server icon";
}

/**
 * Anything unrecognised reads as `invite`, matching the server's own
 * normaliseJoinPolicy. A newer value must leave a server harder to get into.
 */
function normalizeJoinPolicy(v: unknown): JoinPolicy {
  return v === "open" || v === "request" ? v : "invite";
}
type CensorStyle = "grawlix" | "emoji" | "asterisks" | "block" | "hearts";

type ServerSettingsPayload = {
  serverId: string;
  isOwner: boolean;
  isConfigured: boolean;
  displayName: string;
  description: string;
  iconUrl: string | null;
  avatarMaxBytes?: number | null;
  uploadMaxBytes?: number | null;
  emojiMaxBytes?: number | null;
  profanityMode?: ProfanityMode;
  profanityCensorStyle?: CensorStyle;
  systemChannelId?: string | null;
  lanOpen?: boolean;
  joinPolicy?: JoinPolicy;
  discoverable?: boolean;
  spamFilter?: boolean;
  spamSensitivity?: SpamSensitivity;
  videoProfiles?: boolean;
  /** Absent on a server from before GRYT-2159, which then shows no choice. */
  chatVideoMode?: ChatVideoMode;
  /** Absent on a server from before the setting, which then shows no switch. */
  externalEmojis?: boolean;
  /** Absent on a server from before GRYT-2055, which then shows no switch. */
  linkHistory?: boolean;
  /** What this host can do with uploads; an older server sends nothing. */
  media?: { checked?: boolean; video?: boolean };
};

export type ServerOverviewInitialSettings = {
  displayName?: string;
  description?: string;
};

export function ServerOverviewTab({
  host,
  socket,
  accessToken,
  initialSettings,
  channels = [],
  section,
}: {
  host: string;
  socket?: {
    connected: boolean;
    emit: (event: string, data?: unknown) => void;
    on: (event: string, handler: (payload: unknown) => void) => void;
    off: (event: string, handler: (payload: unknown) => void) => void;
  };
  accessToken: string | null;
  initialSettings?: ServerOverviewInitialSettings;
  channels?: Channel[];
  /** One sub-page of Settings. Absent shows them all. */
  section?: "profile" | "uploads" | "chat" | "joining";
}) {
  const shows = (s: string) => !section || section === s;
  const { nickname } = useSettings();

  const MAX_ICON_SIZE_BYTES = 25 * 1024 * 1024;

  /**
   * Whether this member may change any of this. `manage_server` is owner-only by
   * default, so an owner who grants it should get a form that works.
   */
  const { can } = useServerPermissions(host);
  const canEdit = can("manage_server");
  const [displayName, setDisplayName] = useState("");
  const [description, setDescription] = useState("");
  const [isUploadingIcon, setIsUploadingIcon] = useState(false);
  const [isClearingIcon, setIsClearingIcon] = useState(false);
  const [iconUrl, setIconUrl] = useState<string | null>(null);
  const [iconCacheBuster, setIconCacheBuster] = useState(0);
  const iconInputRef = useRef<HTMLInputElement>(null);
  const [showClearIconConfirm, setShowClearIconConfirm] = useState(false);

  const iconBusy = isUploadingIcon || isClearingIcon;

  const [profanityMode, setProfanityMode] = useState<ProfanityMode>("censor");
  const [censorStyle, setCensorStyle] = useState<CensorStyle>("emoji");
  const [systemChannelId, setSystemChannelId] = useState<string | null>(null);
  const [lanOpen, setLanOpen] = useState(false);
  const [joinPolicy, setJoinPolicy] = useState<JoinPolicy>("invite");
  const [discoverable, setDiscoverable] = useState(true);
  const [spamFilter, setSpamFilter] = useState(true);
  const [spamSensitivity, setSpamSensitivity] = useState<SpamSensitivity>("normal");
  const [videoProfiles, setVideoProfiles] = useState(true);
  const [chatVideoMode, setChatVideoMode] = useState<ChatVideoMode | null>(null);
  const [externalEmojis, setExternalEmojis] = useState<boolean | null>(null);
  const [linkHistory, setLinkHistory] = useState<boolean | null>(null);
  const [media, setMedia] = useState<{ checked: boolean; video: boolean } | null>(null);

  const [autosaving, setAutosaving] = useState(false);
  const pendingSaveCountRef = useRef(0);
  const lastSettingsRef = useRef<{
    displayName: string;
    description: string;
    avatarMaxBytes: number | null;
    uploadMaxBytes: number | null;
    emojiMaxBytes: number | null;
    profanityMode: ProfanityMode;
    profanityCensorStyle: CensorStyle;
    systemChannelId: string | null;
    lanOpen: boolean;
    joinPolicy: JoinPolicy;
    discoverable: boolean;
    spamFilter: boolean;
    spamSensitivity: SpamSensitivity;
    videoProfiles: boolean;
    chatVideoMode: ChatVideoMode;
    externalEmojis: boolean;
    linkHistory: boolean;
  } | null>(null);

  const [avatarMaxMb, setAvatarMaxMb] = useState<string>("");
  const [uploadMaxMb, setUploadMaxMb] = useState<string>("");
  const [emojiMaxMb, setEmojiMaxMb] = useState<string>("");

  const effectiveAccessToken = useMemo(() => accessToken || getServerAccessToken(host), [accessToken, host]);

  const textChannels = useMemo(
    () => channels.filter((c) => c.type === "text"),
    [channels],
  );

  // Apply any initial settings when host changes (best-effort prefill).
  useEffect(() => {
    if (!initialSettings) return;
    if (typeof initialSettings.displayName === "string") setDisplayName(initialSettings.displayName);
    if (typeof initialSettings.description === "string") setDescription(initialSettings.description);
  }, [host, initialSettings]);

  const isServerSettingsPayload = (x: unknown): x is ServerSettingsPayload => {
    if (!x || typeof x !== "object") return false;
    const p = x as Partial<ServerSettingsPayload>;
    return typeof p.serverId === "string" &&
      typeof p.isOwner === "boolean" &&
      typeof p.isConfigured === "boolean" &&
      typeof p.displayName === "string" &&
      typeof p.description === "string" &&
      typeof p.iconUrl !== "undefined";
  };

  // Fetch current settings when opened/host changes.
  useEffect(() => {
    if (!host) return;
    if (!socket) return;
    if (!socket.connected) return;

    const onSettings = (payload: unknown) => {
      if (!isServerSettingsPayload(payload)) return;
      const wasSaving = pendingSaveCountRef.current > 0;

      setIconUrl(payload.iconUrl || null);

      const toMbString = (bytes?: number | null) => {
        if (!bytes || !Number.isFinite(bytes)) return "";
        const mb = bytes / (1024 * 1024);
        return (Math.round(mb * 10) / 10).toString();
      };

      setProfanityMode(payload.profanityMode ?? "censor");
      setCensorStyle(payload.profanityCensorStyle ?? "emoji");
      setSystemChannelId(payload.systemChannelId ?? null);
      setLanOpen(!!payload.lanOpen);
      setJoinPolicy(normalizeJoinPolicy(payload.joinPolicy));
      setDiscoverable(payload.discoverable !== false);
      setSpamFilter(payload.spamFilter !== false);
      setSpamSensitivity(normalizeSpamSensitivity(payload.spamSensitivity));
      setVideoProfiles(payload.videoProfiles !== false);
      setChatVideoMode(isChatVideoMode(payload.chatVideoMode) ? payload.chatVideoMode : null);
      setExternalEmojis(typeof payload.externalEmojis === "boolean" ? payload.externalEmojis : null);
      setLinkHistory(typeof payload.linkHistory === "boolean" ? payload.linkHistory : null);
      setMedia(payload.media ? { checked: !!payload.media.checked, video: !!payload.media.video } : null);

      if (!wasSaving) {
        setDisplayName(payload.displayName || "");
        setDescription(payload.description || "");
        setAvatarMaxMb(toMbString(payload.avatarMaxBytes));
        setUploadMaxMb(toMbString(payload.uploadMaxBytes));
        setEmojiMaxMb(toMbString(payload.emojiMaxBytes));
      } else {
        toast.success("Settings saved");
      }

      pendingSaveCountRef.current = Math.max(0, pendingSaveCountRef.current - 1);
      if (pendingSaveCountRef.current === 0) setAutosaving(false);

      lastSettingsRef.current = {
        displayName: payload.displayName || "",
        description: payload.description || "",
        avatarMaxBytes: (typeof payload.avatarMaxBytes === "number" && Number.isFinite(payload.avatarMaxBytes)) ? payload.avatarMaxBytes : null,
        uploadMaxBytes: (typeof payload.uploadMaxBytes === "number" && Number.isFinite(payload.uploadMaxBytes)) ? payload.uploadMaxBytes : null,
        emojiMaxBytes: (typeof payload.emojiMaxBytes === "number" && Number.isFinite(payload.emojiMaxBytes)) ? payload.emojiMaxBytes : null,
        profanityMode: payload.profanityMode ?? "censor",
        profanityCensorStyle: payload.profanityCensorStyle ?? "emoji",
        systemChannelId: payload.systemChannelId ?? null,
        lanOpen: !!payload.lanOpen,
        joinPolicy: normalizeJoinPolicy(payload.joinPolicy),
        discoverable: payload.discoverable !== false,
        spamFilter: payload.spamFilter !== false,
        spamSensitivity: normalizeSpamSensitivity(payload.spamSensitivity),
        videoProfiles: payload.videoProfiles !== false,
        chatVideoMode: isChatVideoMode(payload.chatVideoMode) ? payload.chatVideoMode : "original",
        externalEmojis: payload.externalEmojis === true,
        linkHistory: payload.linkHistory !== false,
      };
    };

    const onError = (payload: unknown) => {
      if (!payload || typeof payload !== "object") return;
      const err = payload as { error?: string; message?: string };
      if (err.error === "settings_update_failed" || err.error === "forbidden" || err.error === "token_invalid") {
        if (pendingSaveCountRef.current > 0) {
          pendingSaveCountRef.current = 0;
          setAutosaving(false);
          toast.error(err.message || "Failed to save settings.");
          socket.emit("server:settings:get");
        }
      }
    };

    socket.on("server:settings", onSettings);
    socket.on("server:error", onError);
    socket.emit("server:settings:get");

    const retryTimer = setTimeout(() => {
      if (!lastSettingsRef.current) {
        socket.emit("server:settings:get");
      }
    }, 3000);

    return () => {
      socket.off("server:settings", onSettings);
      socket.off("server:error", onError);
      clearTimeout(retryTimer);
    };
  }, [host, socket]);


  const ensureJoined = () => {
    if (!socket?.connected) return;
    if (!nickname) return;
    socket.emit("server:join", { nickname });
  };

  const parseMbToBytes = (s: string): number | null => {
    const raw = (s || "").trim();
    if (!raw) return null;
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) return null;
    return Math.floor(n * 1024 * 1024);
  };
  const emitSettingsUpdate = (patch: Partial<{
    displayName: string;
    description: string;
    avatarMaxBytes: number | null;
    uploadMaxBytes: number | null;
    emojiMaxBytes: number | null;
    profanityMode: ProfanityMode;
    profanityCensorStyle: CensorStyle;
    systemChannelId: string | null;
    lanOpen: boolean;
    joinPolicy: JoinPolicy;
    discoverable: boolean;
    spamFilter: boolean;
    spamSensitivity: SpamSensitivity;
    videoProfiles: boolean;
    chatVideoMode: ChatVideoMode;
    externalEmojis: boolean;
    linkHistory: boolean;
  }>): boolean => {
    if (!host || !socket || !socket.connected) {
      toast.error("Not connected to the server.");
      return false;
    }
    if (!effectiveAccessToken) {
      ensureJoined();
      toast.error("You're not signed in to this server. Leave it and join again.");
      return false;
    }
    if (!canEdit) {
      toast.error("Only the server owner can change settings.");
      return false;
    }

    if (lastSettingsRef.current) {
      lastSettingsRef.current = { ...lastSettingsRef.current, ...patch };
    }

    pendingSaveCountRef.current += 1;
    setAutosaving(true);
    socket.emit("server:settings:update", {
      accessToken: effectiveAccessToken,
      ...patch,
    });
    return true;
  };

  const saveIfChanged = (patch: Parameters<typeof emitSettingsUpdate>[0]): boolean => {
    const last = lastSettingsRef.current;
    if (last) {
      const entries = Object.entries(patch) as Array<[keyof typeof patch, string | number | null | boolean | undefined]>;
      const changed = entries.some(([k, v]) => last[k] !== v);
      if (!changed) return true;
    }
    return emitSettingsUpdate(patch);
  };

  const uploadIcon = async (file: File) => {
    if (!host) return;
    if (!socket || !socket.connected) {
      toast.error("Not connected to the server.");
      return;
    }
    if (!effectiveAccessToken) {
      await ensureJoined();
      return;
    }
    if (!canEdit) {
      toast.error("Only the server owner can change the icon.");
      return;
    }
    if (file.size > MAX_ICON_SIZE_BYTES) {
      toast.error("Icon too large (max 25MB).");
      return;
    }
    if (!/^image\/(png|jpeg|webp|gif|avif)$/i.test(file.type || "")) {
      toast.error("Unsupported icon format. Use PNG, JPEG, WebP, GIF, or AVIF.");
      return;
    }
    setIsUploadingIcon(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const resp = await fetch(`${getServerHttpBase(host)}/api/server/icon`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${effectiveAccessToken}`,
        },
        body: form,
      });
      const raw = await resp.text().catch(() => "");
      let data: Record<string, unknown> = {};
      try {
        data = raw ? JSON.parse(raw) : {};
      } catch {
        data = {};
      }
      if (!resp.ok) {
        const msg = responseError(data, raw, resp);
        throw new Error(msg);
      }
      toast.success("Icon updated");
      setIconCacheBuster((v) => v + 1);
      socket?.emit("server:settings:get");
      socket?.emit("server:details");
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Icon upload failed");
    } finally {
      setIsUploadingIcon(false);
    }
  };

  const clearIcon = async () => {
    if (!host) return;
    if (!socket || !socket.connected) {
      toast.error("Not connected to the server.");
      return;
    }
    if (!effectiveAccessToken) {
      await ensureJoined();
      return;
    }
    if (!canEdit) {
      toast.error("Only the server owner can change the icon.");
      return;
    }

    setIsClearingIcon(true);
    try {
      const resp = await fetch(`${getServerHttpBase(host)}/api/server/icon`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${effectiveAccessToken}`,
        },
      });
      const raw = await resp.text().catch(() => "");
      let data: Record<string, unknown> = {};
      try {
        data = raw ? JSON.parse(raw) : {};
      } catch {
        data = {};
      }
      if (!resp.ok) {
        const msg = responseError(data, raw, resp);
        throw new Error(msg);
      }

      setIconUrl(null);
      setIconCacheBuster((v) => v + 1);
      toast.success("Icon cleared");
      socket?.emit("server:settings:get");
      socket?.emit("server:details");
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Failed to clear icon");
    } finally {
      setIsClearingIcon(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {shows("profile") && (<>
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-sm">
          {canEdit
            ? "Update the server display name and icon."
            : "You can see these settings, but your role cannot change them."}
        </span>
        {canEdit && (
          <Button
            size="small"
            tone="neutral"
            onClick={() => window.dispatchEvent(new CustomEvent("owner_tour_start", { detail: { host } }))}
          >
            Show me around
          </Button>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">
          Server
        </span>
        <span className="text-sm">
          {host}
        </span>
      </div>

      <div className="flex flex-col gap-2" data-tour="server-name">
        <span className="text-sm font-medium">
          Display name
        </span>
        <TextField
          value={displayName}
          onChange={(e: ChangeEvent<HTMLInputElement>) => setDisplayName(e.target.value)}
          onBlur={() => saveIfChanged({ displayName: displayName.trim() })}
          placeholder="My Gryt Server"
          disabled={!canEdit}
        />
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">
          Description
        </span>
        <TextField
          multiline
          minRows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          onBlur={() => saveIfChanged({ description: description.trim() })}
          placeholder="A place to hang out"
          disabled={!canEdit}
          style={{ minHeight: 90 }}
        />
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">
          Server icon
        </span>
        {/** Only the avatar is clickable (not whitespace). */}
        <div className="flex flex-col items-center gap-2" style={{
            cursor: "default",
            opacity: iconBusy ? 0.6 : 1,
            transition: "opacity 200ms",
            paddingTop: 8,
            paddingBottom: 4,
          }}>
          <button
            type="button"
            disabled={!canEdit || iconBusy}
            onClick={() => iconInputRef.current?.click()}
            aria-label="Change server icon"
            style={{
              all: "unset",
              cursor: canEdit && !iconBusy ? "pointer" : "default",
              borderRadius: 9999,
            }}
          >
            <div style={{ position: "relative" }}>
              <Avatar
                size="large"
                className="h-24 w-24 text-3xl"
                src={iconUrl ? `${getServerHttpBase(host)}/icon?v=${iconCacheBuster}` : undefined}
                fallback={displayName || host ? <GeneratedServerIcon seed={displayName || host} /> : "S"}
              />
              {canEdit && (
                <div className="flex items-center justify-center" style={{
                    position: "absolute",
                    bottom: 0,
                    right: 0,
                    width: 28,
                    height: 28,
                    borderRadius: "50%",
                    background: "var(--gryt-accent-9)",
                    color: "var(--color-gryt-on-accent)",
                    boxShadow: "0 1px 4px var(--gryt-neutral-a5)",
                  }}>
                  <PiCameraFill size={14} />
                </div>
              )}
            </div>
          </button>
          <span className="text-xs">
            {iconHint({ isUploadingIcon, isClearingIcon, canEdit })}
          </span>
        </div>

        {canEdit && iconUrl ? (
          <>
            <Button size="small"
              disabled={isUploadingIcon || isClearingIcon}
              onClick={() => setShowClearIconConfirm(true)}
              style={{ alignSelf: "center" }}
            >
              <PiTrashSimpleFill size={16} />
              Clear icon
            </Button>
            <ConfirmDialog
              open={showClearIconConfirm}
              onOpenChange={(open) => { if (!open) setShowClearIconConfirm(false); }}
              title="Clear server icon?"
              description="This will remove the current server icon. You can upload a new one at any time."
              confirmLabel="Clear icon"
              onConfirm={clearIcon}
            />
          </>
        ) : null}
        <input
          ref={iconInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
          style={{ display: "none" }}
          disabled={!canEdit || isUploadingIcon || isClearingIcon}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) uploadIcon(f);
            e.currentTarget.value = "";
          }}
        />
      </div>
      </>)}

      {shows("uploads") && (<>
      {media && (
        <div className="flex flex-col gap-2" data-tour="server-uploads">
          <span className="text-sm font-medium">Uploads</span>
          <span className="text-xs" style={{ lineHeight: 1.4 }}>
            {media.checked
              ? "New pictures and videos are checked and written out again in a sandbox before anyone sees them."
              : "This server can't check uploads in a sandbox, so it shrinks pictures itself and can't take videos. Hosting from the Gryt desktop app, or with Docker, does both."}
          </span>
          <div className="flex items-center gap-2">
            <Switch
              checked={media.video && videoProfiles}
              onCheckedChange={(v) => {
                setVideoProfiles(v);
                if (!saveIfChanged({ videoProfiles: v })) setVideoProfiles(!v);
              }}
              disabled={!canEdit || !media.video}
            />
            <span className="text-sm">Let members use video avatars and banners</span>
          </div>
          <span className="text-xs text-gryt-muted" style={{ lineHeight: 1.4 }}>
            {media.video
              ? "Each video becomes a silent clip of up to ten seconds, at the size of the card."
              : "Not available here: it needs the same sandbox."}
          </span>
          {media.video && chatVideoMode !== null && (
            <>
              <span className="text-sm font-medium">Videos in chat</span>
              <Select
                className="max-w-80"
                value={chatVideoMode}
                onValueChange={(v) => {
                  if (!isChatVideoMode(v)) return;
                  const previous = chatVideoMode;
                  setChatVideoMode(v);
                  if (!saveIfChanged({ chatVideoMode: v })) setChatVideoMode(previous);
                }}
                disabled={!canEdit}
                options={[
                  { label: "Original quality", value: "original" },
                  { label: "Balanced: up to 1080p, 60 fps", value: "balanced" },
                  { label: "Save space: 720p, 30 fps", value: "small" },
                ]}
              />
              <span className="text-xs text-gryt-muted" style={{ lineHeight: 1.4 }}>
                {chatVideoMode === "original"
                  ? "Videos most devices can play are kept as sent, and others are converted at full size. Higher quality fills your storage faster."
                  : "Every video is converted, which keeps files smaller."}
                {" "}Location and other hidden data are always removed.
              </span>
            </>
          )}
        </div>
      )}
      </>)}

      {shows("uploads") && (<>
      {externalEmojis !== null && (
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">Emoji from other servers</span>
          <div className="flex items-center gap-2">
            <Switch
              checked={externalEmojis}
              onCheckedChange={(v) => {
                setExternalEmojis(v);
                if (!saveIfChanged({ externalEmojis: v })) setExternalEmojis(!v);
              }}
              disabled={!canEdit}
            />
            <span className="text-sm">Let members use custom emoji from their other servers</span>
          </div>
          <span className="text-xs text-gryt-muted" style={{ lineHeight: 1.4 }}>
            Each one loads through this server, so the server it's from never sees who reads it. This server can't check what the picture shows.
          </span>
        </div>
      )}
      </>)}

      {shows("chat") && (<>
      {linkHistory !== null && (
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">Linking a new device</span>
          <div className="flex items-center gap-2">
            <Switch
              checked={linkHistory}
              onCheckedChange={(v) => {
                setLinkHistory(v);
                if (!saveIfChanged({ linkHistory: v })) setLinkHistory(!v);
              }}
              disabled={!canEdit}
            />
            <span className="text-sm">Carry members&rsquo; old messages to a device they link</span>
          </div>
          <span className="text-xs text-gryt-muted" style={{ lineHeight: 1.4 }}>
            The messages wait here for up to an hour, locked so this server can&rsquo;t read them. Turned off, a member&rsquo;s old messages stay on the device they link from, unless another of their servers carries them.
          </span>
        </div>
      )}
      </>)}

      {shows("uploads") && (<>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">
          Limits (optional)
        </span>
        <span className="text-sm">
          Leave blank for defaults. These affect uploads and voice bandwidth.
        </span>

        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">
            Max avatar upload (MB)
          </span>
          <TextField
            type="number"
            inputMode="decimal"
            step="0.5"
            min="0"
            value={avatarMaxMb}
            onChange={(e) => setAvatarMaxMb(e.target.value)}
            onBlur={() => saveIfChanged({ avatarMaxBytes: parseMbToBytes(avatarMaxMb) })}
            placeholder="e.g. 5"
            disabled={!canEdit}
          />
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">
            Max file upload (MB)
          </span>
          <TextField
            type="number"
            inputMode="decimal"
            step="1"
            min="0"
            value={uploadMaxMb}
            onChange={(e) => setUploadMaxMb(e.target.value)}
            onBlur={() => saveIfChanged({ uploadMaxBytes: parseMbToBytes(uploadMaxMb) })}
            placeholder="e.g. 25"
            disabled={!canEdit}
          />
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">
            Max emoji upload (MB)
          </span>
          <TextField
            type="number"
            inputMode="decimal"
            step="0.5"
            min="0"
            value={emojiMaxMb}
            onChange={(e) => setEmojiMaxMb(e.target.value)}
            onBlur={() => saveIfChanged({ emojiMaxBytes: parseMbToBytes(emojiMaxMb) })}
            placeholder="e.g. 5"
            disabled={!canEdit}
          />
        </div>

      </div>
      </>)}

      {shows("chat") && (<>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">
          Profanity filter
        </span>
        <span className="text-xs" style={{ lineHeight: 1.4 }}>
          Controls how profane messages are handled on this server.
        </span>
        <div className="flex gap-2 flex-wrap">
          <div style={{ flex: "1 1 180px", minWidth: 0 }}>
            <Select
              value={profanityMode}
              onValueChange={(v) => {
                const mode = v as ProfanityMode;
                setProfanityMode(mode);
                saveIfChanged({ profanityMode: mode });
              }}
              disabled={!canEdit}
              options={[
                { label: "Off — no filtering", value: "off" },
                {
                  label: "Flag — blur profanity (clients can reveal)",
                  value: "flag",
                },
                { label: "Censor — replace profanity", value: "censor" },
                { label: "Block — reject message entirely", value: "block" },
              ]}
            />
          </div>
          {profanityMode === "censor" && (
            <div style={{ flex: "1 1 180px", minWidth: 0 }}>
              <Select
                value={censorStyle}
                onValueChange={(v) => {
                  const style = v as CensorStyle;
                  setCensorStyle(style);
                  saveIfChanged({ profanityCensorStyle: style });
                }}
                disabled={!canEdit}
                placeholder="Replacement style"
                options={[
                  { label: "Symbols — $#@!%&*", value: "grawlix" },
                  { label: "Asterisks — ****", value: "asterisks" },
                  { label: "Swear emoji — 🤬🤬", value: "emoji" },
                  { label: "Black bars — ████", value: "block" },
                  { label: "Hearts — ♥♥♥♥", value: "hearts" },
                ]}
              />
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">
          Spam filter
        </span>
        <span className="text-xs" style={{ lineHeight: 1.4 }}>
          Times out anyone who floods chat: the same message over and over, bursts
          of links or mentions, or DMs to lots of people at once. It never touches
          the owner, moderators or approved bots. Every timeout goes in the audit
          log, and repeat offenders get longer ones each time: a minute, then ten,
          then an hour, then a day.
        </span>
        <div className="flex items-center gap-2">
          <Switch
            checked={spamFilter}
            onCheckedChange={(v) => {
              setSpamFilter(v);
              if (!saveIfChanged({ spamFilter: v })) setSpamFilter(!v);
            }}
            disabled={!canEdit}
          />
          <span className="text-sm">Time out spammers automatically</span>
        </div>
        {spamFilter && (
          <Select
            className="max-w-80"
            value={spamSensitivity}
            onValueChange={(v) => {
              const next = normalizeSpamSensitivity(String(v));
              const previous = spamSensitivity;
              setSpamSensitivity(next);
              if (!saveIfChanged({ spamSensitivity: next })) setSpamSensitivity(previous);
            }}
            disabled={!canEdit}
            options={[
              { label: "Low: only obvious floods", value: "low" },
              { label: "Normal", value: "normal" },
              { label: "High: trips sooner, can catch real people", value: "high" },
            ]}
          />
        )}
      </div>
      </>)}

      {shows("chat") && (<>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">
          System messages channel
        </span>
        <span className="text-xs" style={{ lineHeight: 1.4 }}>
          Choose which text channel receives system messages like &ldquo;user joined&rdquo; and &ldquo;user left&rdquo;.
        </span>
        <Select
          className="max-w-80"
          value={systemChannelId ?? "__auto__"}
          onValueChange={(v) => {
            const id = v === "__auto__" ? null : String(v);
            setSystemChannelId(id);
            saveIfChanged({ systemChannelId: id });
          }}
          disabled={!canEdit}
          options={[
            { label: "Auto (first text channel)", value: "__auto__" },
            ...textChannels.map((ch) => ({ label: `#${ch.name}`, value: ch.id })),
          ]}
        />
      </div>
      </>)}

      {shows("joining") && (<>
      <div className="flex flex-col gap-2" data-tour="server-join">
        <span className="text-sm font-medium">
          Who can join
        </span>
        <span className="text-xs" style={{ lineHeight: 1.4 }}>
          Bans still apply whichever of these you pick, but they hold only as
          well as the identity behind them — somebody without a Gryt account can
          make a new one, so lean on invites if that matters.
        </span>
        <Select
          className="max-w-80"
          value={joinPolicy}
          onValueChange={(v) => {
            const next = normalizeJoinPolicy(String(v));
            const previous = joinPolicy;
            setJoinPolicy(next);
            if (!saveIfChanged({ joinPolicy: next })) setJoinPolicy(previous);
          }}
          disabled={!canEdit}
          options={[
            { label: "With an invite", value: "invite" },
            { label: "After you let them in", value: "request" },
            { label: "Anyone, no invite", value: "open" },
          ]}
        />
        {joinPolicy === "request" && (
          <span className="text-xs" style={{ lineHeight: 1.4 }}>
            People who ask show up under <strong>Requests</strong>. Nobody gets in
            until somebody there approves them.
          </span>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">
          LAN access
        </span>
        <span className="text-xs" style={{ lineHeight: 1.4 }}>
          When enabled, clients on the same local network can join without an invite code. Remote connections still require an invite.
        </span>
        <div className="flex items-center gap-2">
          <Switch
            checked={lanOpen}
            onCheckedChange={(v) => {
              setLanOpen(v);
              if (!saveIfChanged({ lanOpen: v })) setLanOpen(!v);
            }}
            disabled={!canEdit}
          />
          <span className="text-sm">Allow anyone on LAN to join</span>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">
          Discoverability
        </span>
        <span className="text-xs" style={{ lineHeight: 1.4 }}>
          When disabled, the server&rsquo;s public info endpoint is hidden. Non-members will not be able to see the server name, description, or member count before joining.
        </span>
        <div className="flex items-center gap-2">
          <Switch
            checked={discoverable}
            onCheckedChange={(v) => {
              setDiscoverable(v);
              if (!saveIfChanged({ discoverable: v })) setDiscoverable(!v);
            }}
            disabled={!canEdit}
          />
          <span className="text-sm">Allow public server info</span>
        </div>
      </div>
      </>)}


      {autosaving ? (
        <div className="flex justify-end">
          <span className="text-sm">Saving…</span>
        </div>
      ) : null}
    </div>
  );
}

