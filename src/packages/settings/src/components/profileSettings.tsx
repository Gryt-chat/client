import { Avatar, Button, IconButton, Select, Tabs, TextField, Tooltip } from "@gryt/ui";
import { AvatarChoiceDialog, OwlDesignerDialog } from "@gryt/ui";
import { useCallback,useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";

import { compressStaticAvatarToLimit, freshUploadsFileUrl, generatedAvatarColor, getAvatarHash, getServerAccessToken, getServerHttpBase, getStoredAvatar, getStoredWorn, getUploadsFileUrl, resolveAvatarSrc, setStoredWorn, useTheme, useUserId } from "@/common";
import { useSettings } from "@/settings";
import { useServerManagement, useSockets } from "@/socket";

import { PiArrowsClockwiseFill, PiCameraFill, PiCheck, PiCopyFill } from "../../../../lib/icons";
import { takeSharedLook, useSharedLook } from "../../../../lib/sharedLook";
import { ConfirmDialog } from "../../../socket/src/components/ConfirmDialog";
import { MemberCardView } from "../../../socket/src/components/memberCard/MemberCardView";
import { EMPTY_CARD, useStoredCard } from "../../../socket/src/lib/memberCard/cardStore";
import { isStillPicture } from "./bannerCrop";
import { AVATAR_SHAPE, bestSize } from "./pictureCrop";
import { PictureCropDialog } from "./PictureCropDialog";
import { RichPresenceSettings } from "./richPresence";
import { SettingsContainer } from "./settingsComponents";
import { WatchedPrograms } from "./watchedPrograms";

/** Counts servers, not tabs, so All Servers is the sixth on screen. Five is
    where the row filled the panel at its normal width. */
const SERVERS_BEFORE_DROPDOWN = 5;

function extForMime(mime: string): string {
  switch ((mime || "").toLowerCase()) {
    case "image/gif": return "gif";
    case "image/png": return "png";
    case "image/jpeg": return "jpg";
    case "image/webp": return "webp";
    case "video/mp4": return "mp4";
    case "video/webm": return "webm";
    case "video/quicktime": return "mov";
    default: return "bin";
  }
}

/**
 * A server stores what its worker produced and the upload endpoint does not accept
 * all of it, so this re-encodes. Animation passes through: a canvas keeps frame one.
 */
async function asUploadableAvatar(blob: Blob): Promise<File> {
  const type = (blob.type || "").toLowerCase();

  if (type === "image/gif" || type === "image/webp") {
    return new File([blob], `avatar.${extForMime(type)}`, { type });
  }

  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;

  const context = canvas.getContext("2d");
  if (!context) throw new Error("no canvas context to read that avatar with");
  context.drawImage(bitmap, 0, 0);
  bitmap.close();

  const png = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png"),
  );
  if (!png) throw new Error("could not re-encode that avatar");

  return new File([png], "avatar.png", { type: "image/png" });
}

const VIDEO_AVATAR_TYPES = ["video/mp4", "video/webm", "video/quicktime"];

/** A still from a video avatar, kept on this device where a picture would be. */
async function posterOfVideo(file: File): Promise<File> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.preload = "auto";
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error("That video can't be played here"));
      video.src = url;
    });
    const side = 256;
    const scale = Math.max(side / video.videoWidth, side / video.videoHeight);
    const sw = side / scale;
    const sh = side / scale;
    const canvas = document.createElement("canvas");
    canvas.width = side;
    canvas.height = side;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no canvas context to read that video with");
    context.drawImage(video, (video.videoWidth - sw) / 2, (video.videoHeight - sh) / 2, sw, sh, 0, 0, side, side);
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!png) throw new Error("could not take a still from that video");
    return new File([png], "avatar.png", { type: "image/png" });
  } finally {
    video.removeAttribute("src");
    URL.revokeObjectURL(url);
  }
}

/** A converted video avatar, fetched whole from a server that has it. */
async function fetchVideoAvatar(host: string, fileId: string): Promise<File> {
  const response = await fetch(freshUploadsFileUrl(getUploadsFileUrl(host, fileId)));
  if (!response.ok) throw new Error(`the server answered ${response.status}`);
  const blob = await response.blob();
  const type = blob.type.startsWith("video/") ? blob.type : "video/mp4";
  return new File([blob], `avatar.${extForMime(type)}`, { type });
}

async function uploadAvatarToHost(host: string, file: Blob): Promise<{ avatarFileId?: string; processing?: boolean }> {
  const token = getServerAccessToken(host);
  if (!token) throw new Error("Not authenticated with this server. Try reconnecting.");
  const form = new FormData();
  const ext = extForMime(file.type || "");
  form.append("file", file, `avatar.${ext}`);
  const base = getServerHttpBase(host);
  const r = await fetch(`${base}/api/uploads/avatar`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const raw = await r.text().catch(() => "");
  let data: Record<string, unknown> = {};
  try {
    data = raw ? JSON.parse(raw) : {};
  } catch {
    data = {};
  }
  if (!r.ok) {
    throw new Error(uploadError(data, raw, r));
  }
  return (data || {}) as { avatarFileId?: string; processing?: boolean };
}

async function removeAvatarFromHost(host: string): Promise<void> {
  const token = getServerAccessToken(host);
  if (!token) throw new Error("Not authenticated with this server. Try reconnecting.");
  const base = getServerHttpBase(host);
  const r = await fetch(`${base}/api/uploads/avatar`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  const raw = await r.text().catch(() => "");
  let data: Record<string, unknown> = {};
  try {
    data = raw ? JSON.parse(raw) : {};
  } catch {
    data = {};
  }
  if (!r.ok) {
    throw new Error(uploadError(data, raw, r));
  }
}

interface ProfileEditorProps {
  nickname: string;
  avatarUrl: string | null;
  /** Separate from avatarUrl, so "Remove avatar" keys off whether one was
      uploaded: a generated face is not something to remove. */
  generatedAvatarUrl?: string;
  /** The designed look, if there is one. Outranks `avatarUrl` — see `resolveAvatarSrc`. */
  worn?: string | null;
  initial: string;
  uploading: boolean;
  removing: boolean;
  onSaveNickname: (name: string) => void;
  onPickAvatar: () => void;
  onRemoveAvatar: () => void;
  serverLabel?: string;
  /** Set only on a per-server tab. Distinct from serverLabel, which the All
   *  Servers tab also uses for its own heading. */
  scopedToServer?: string;
}

function ProfileEditor({
  nickname,
  avatarUrl,
  generatedAvatarUrl,
  worn,
  initial,
  uploading,
  removing,
  onSaveNickname,
  onPickAvatar,
  onRemoveAvatar,
  serverLabel,
  scopedToServer,
}: ProfileEditorProps) {
  const [draft, setDraft] = useState(nickname);
  const [showRemoveConfirm, setShowRemoveConfirm] = useState(false);
  const removedFrom = scopedToServer ?? (serverLabel && "all your servers");

  // From the box, not what is saved: the nickname is the seed, so this is the
  // only way to see what you are about to look like.
  const previewSrc = resolveAvatarSrc(avatarUrl, draft, worn) || generatedAvatarUrl;

  useEffect(() => {
    setDraft(nickname);
  }, [nickname]);

  const handleSave = useCallback(() => {
    const trimmed = draft.trim().substring(0, 20);
    if (trimmed.length > 0 && trimmed !== nickname) {
      onSaveNickname(trimmed);
      setDraft(trimmed);
    }
  }, [draft, nickname, onSaveNickname]);

  return (
    <div className="flex flex-col gap-6 items-center" style={{ paddingTop: 8 }} data-tour="profile-editor">
      {serverLabel && (
        <span className="text-sm font-medium">
          {serverLabel}
        </span>
      )}

      <div className="flex flex-col items-center gap-2" style={{ cursor: "default", opacity: uploading || removing ? 0.6 : 1, transition: "opacity 200ms" }}>
        <button
          type="button"
          disabled={uploading || removing}
          onClick={onPickAvatar}
          aria-label="Change avatar"
          title={bestSize(AVATAR_SHAPE)}
          style={{
            all: "unset",
            cursor: uploading || removing ? "default" : "pointer",
            borderRadius: 9999,
          }}
        >
          <div style={{ position: "relative" }}>
            <Avatar
              size="large"
              className="h-24 w-24 text-3xl"
              src={previewSrc}
              fallback={initial}
            />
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
          </div>
        </button>
        <span className="text-xs">
          {avatarHint(uploading, removing)}
        </span>
      </div>

      {avatarUrl ? (
        <>
          <Button size="small"
            disabled={uploading || removing}
            onClick={() => setShowRemoveConfirm(true)}
          >
            Remove avatar
          </Button>
          <ConfirmDialog
            open={showRemoveConfirm}
            onOpenChange={(open) => { if (!open) setShowRemoveConfirm(false); }}
            title="Remove avatar?"
            description={`Your avatar will be removed${removedFrom ? ` from ${removedFrom}` : ""}. This action cannot be undone.`}
            confirmLabel="Remove"
            onConfirm={onRemoveAvatar}
          />
        </>
      ) : null}

      <div className="flex items-center justify-center" style={{ width: "100%" }}>
        <div className="flex flex-col gap-2" style={{ maxWidth: 400, width: "100%" }}>
          <span className="font-medium text-sm">
            Nickname
          </span>
          {/*
            On a server tab this is a statement of fact — the value comes from
            that server's member list, so it is literally what everyone there
            sees. On the All Servers tab it is not: that is the local default
            applied to servers you join next, and it only reaches the servers
            you are already on when you press Sync. Saying "will see you" in
            both places is what let a local name of "Sivert" sit next to a
            server holding "Unknown" without anything looking wrong.
          */}
          <span className="text-xs">
            {scopedToServer
              ? `This is how other people on ${scopedToServer} see you.`
              : "This is your main identity. It follows the first server in your sidebar, and servers you join get it. Use Sync to apply it to servers you're already on."}
          </span>
          <TextField
            placeholder="Enter a nickname"
            maxLength={20}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={handleSave}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                handleSave();
                (e.target as HTMLInputElement).blur();
              }
            }}
          />
        </div>
      </div>
    </div>
  );
}

/**
 * Outside the server tabs, because the nickname and picture are per server and
 * this is not. A server whose role refuses it simply does not show the line.
 */
function ActivityField() {
  const { activity, setActivity } = useSettings();
  const [draft, setDraft] = useState(activity);

  // Follow the stored value when something else changes it — a plugin setting
  // it, or another window of the same account.
  useEffect(() => setDraft(activity), [activity]);

  const save = () => {
    const trimmed = draft.trim();
    if (trimmed !== activity) setActivity(trimmed);
  };

  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm font-bold">What you are doing</span>
      <span className="text-xs text-gryt-muted">
        Shown under your name on every server you are on. Leave it empty for nothing.
      </span>
      <TextField
        placeholder="What are you up to?"
        /* The server caps at 96 and truncates, so this says the same number
           earlier: a box that stops is clearer than one that loses the end. */
        maxLength={96}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            save();
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
    </div>
  );
}

function uploadError(data: Record<string, unknown>, raw: string, r: Response): string {
  const said = [data.message, data.error].find((v): v is string => typeof v === "string" && v.trim().length > 0);
  return said ?? (raw.trim() || `HTTP ${r.status} ${r.statusText || ""}`.trim());
}

function reasonText(reason: unknown, fallback: string): string {
  if (reason instanceof Error) return reason.message;
  return typeof reason === "string" ? reason : fallback;
}

function avatarHint(uploading: boolean, removing: boolean): string {
  if (uploading) return "Uploading...";
  return removing ? "Removing..." : "Click to change avatar";
}

export function ProfileSettings() {
  const userId = useUserId();
  const { nickname, setNickname, avatarDataUrl, setAvatarDataUrl, setAvatarFile } =
    useSettings();
  const { servers } = useServerManagement();
  const { sockets, serverDetailsList, serverProfiles, setServerProfiles } = useSockets();
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [copied, setCopied] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const serverHosts = Object.keys(servers);
  const connectedHosts = serverHosts.filter(h => sockets[h]?.connected);
  const [selectedTab, setSelectedTab] = useState("all");
  const pendingActionRef = useRef<{ type: "pick" | "remove"; host: string | null }>({ type: "pick", host: null });

  const getAvatarMaxBytes = (hosts: string[]) => {
    const defaultMax = 5 * 1024 * 1024;
    return hosts.reduce((min, h) => {
      const v = serverDetailsList?.[h]?.server_info?.avatar_max_bytes;
      if (typeof v === "number" && Number.isFinite(v) && v > 0) return Math.min(min, v);
      return min;
    }, defaultMax);
  };

  /**
   * Per host, because a profile change goes to several at once and they will not
   * agree. The catalogue separates an old server from a withheld permission.
   */
  const mayUploadPicture = (host: string): boolean => {
    const info = serverDetailsList[host]?.server_info;
    const catalogue = info?.permission_catalogue;
    if (Array.isArray(catalogue) && !catalogue.includes("upload_avatar_image")) return true;
    if (!Array.isArray(info?.permissions)) return true;
    return info.permissions.includes("upload_avatar_image");
  };

  const processAndUpload = async (file: File, requestedHosts: string[], worn: string | null) => {
    let hosts = requestedHosts;
    const minAvatarMaxBytes = getAvatarMaxBytes(hosts);

    if (file.size > 25 * 1024 * 1024) {
      toast.error("Avatar file too large (max 25MB).");
      return;
    }

    let uploadFile: File = file;
    const isVideo = VIDEO_AVATAR_TYPES.includes((file.type || "").toLowerCase());
    // The server turns a video into a short silent clip; this device keeps a still of it.
    let localFile: File = file;
    if (isVideo) {
      if (hosts.length === 0) {
        toast.error("A video avatar lives on a server, so connect to one first.");
        return;
      }
      try {
        localFile = await posterOfVideo(file);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "That video can't be played here");
        return;
      }
    }

    const isAnimatedFormat = ["image/gif", "image/webp"].includes((file.type || "").toLowerCase());
    if (!isAnimatedFormat && !isVideo) {
      try {
        const blob = await compressStaticAvatarToLimit(file, { maxBytes: minAvatarMaxBytes, sizePx: 256 });
        if (blob instanceof Blob) {
          const ext = extForMime(blob.type || file.type || "");
          uploadFile = new File([blob], `avatar.${ext}`, { type: blob.type || file.type });
        }
      } catch {
        uploadFile = file;
      }
    }

    /* An owl is a string every client draws, so it arrives without the PNG:
       `upload_avatar_image` restricts files, not having an avatar. */
    const permitted = hosts.filter(mayUploadPicture);
    const refused = hosts.filter((h) => !permitted.includes(h));

    if (refused.length > 0) {
      if (worn) {
        refused.forEach((host) => {
          sockets[host]?.emit("profile:update", { avatarWorn: worn });
          sockets[host]?.emit("members:fetch");
          setServerProfiles((prev) => ({
            ...prev,
            [host]: { ...prev[host], avatarWorn: worn },
          }));
        });
      } else if (permitted.length === 0) {
        toast.error(
          hosts.length === 1
            ? "This server does not let you upload a picture. Designing an owl still works."
            : "None of these servers let you upload a picture. Designing an owl still works.",
        );
        return;
      }
    }

    hosts = permitted;

    // A video only goes to servers that take one; the rest keep the avatar they have.
    if (isVideo) {
      const takesVideo = hosts.filter((h) => serverDetailsList?.[h]?.server_info?.video_profiles === true);
      if (takesVideo.length === 0) {
        toast.error(hosts.length === 1 ? "This server doesn't take video avatars. Pick a picture instead." : "None of these servers take video avatars. Pick a picture instead.");
        return;
      }
      if (takesVideo.length < hosts.length) {
        toast(`Your video goes to the ${takesVideo.length} of ${hosts.length} servers that take one. The others keep your current avatar.`);
      }
      hosts = takesVideo;
    }

    setUploading(true);
    try {
      if (hosts.length === 0) {
        await setAvatarFile(uploadFile);
        setStoredWorn(worn);
        toast("Avatar saved. Your servers get it next time you connect.");
        return;
      }

      const [results, uploadHash] = await Promise.all([
        Promise.allSettled(hosts.map((h) => uploadAvatarToHost(h, uploadFile))),
        getAvatarHash(isVideo ? localFile : uploadFile).catch(() => null),
      ]);

      const failed: Array<{ host: string; reason: string }> = [];
      let anySuccess = false;
      let anyProcessing = false;

      results.forEach((r, idx) => {
        const host = hosts[idx];
        if (r.status !== "fulfilled") {
          const reason = reasonText(r.reason, "Upload failed");
          failed.push({ host, reason });
          return;
        }

        anySuccess = true;
        if (r.value.processing) anyProcessing = true;
        const { avatarFileId } = r.value;
        if (avatarFileId) {
          localStorage.setItem(`avatarFileId:${host}`, avatarFileId);
          if (uploadHash) localStorage.setItem(`avatarHash:${host}`, uploadHash);
          setServerProfiles(prev => ({
            ...prev,
            [host]: {
              ...prev[host],
              avatarFileId,
              avatarUrl: getUploadsFileUrl(host, avatarFileId, isVideo ? { thumb: true } : undefined),
              avatarWorn: worn,
              avatarVideo: isVideo,
            },
          }));
        }
        // An explicit null for a photograph: somebody who had a designed owl needs
        // the old string cleared, or it draws over the picture they chose.
        sockets[host]?.emit("profile:update", { avatarWorn: worn });
        sockets[host]?.emit("avatar:updated");
        sockets[host]?.emit("members:fetch");
      });

      if (anySuccess) {
        await setAvatarFile(isVideo ? localFile : uploadFile);
        setStoredWorn(worn);
      }

      if (failed.length > 0) {
        console.warn("[Avatar] upload failed:", failed);
        if (hosts.length === 1) {
          toast.error("Your avatar didn't upload. Try again in a moment.");
        } else {
          toast.error(`Your avatar didn't upload to ${failed.length} of your ${hosts.length} servers. Try again in a moment.`);
        }
      } else if (anySuccess && isVideo) {
        toast("Your video is uploaded. It shows on your card once the server has converted it.");
      } else if (anySuccess && anyProcessing) {
        toast("Your avatar has been uploaded. It's being processed by the server \u2014 once done, your avatar will be animated.");
      } else if (anySuccess) {
        toast.success("Avatar updated");
      }
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveAvatar = async (hosts: string[]) => {
    if (uploading || removing) return;

    setRemoving(true);
    try {
      if (hosts.length === 0) {
        await setAvatarFile(null);
        setAvatarDataUrl(null);
        toast("Avatar removed. Your servers catch up next time you connect.");
        return;
      }

      const results = await Promise.allSettled(hosts.map((h) => removeAvatarFromHost(h)));

      const failed: Array<{ host: string; reason: string }> = [];
      let anySuccess = false;

      results.forEach((r, idx) => {
        const host = hosts[idx];
        if (r.status !== "fulfilled") {
          const reason = reasonText(r.reason, "Remove failed");
          failed.push({ host, reason });
          return;
        }
        anySuccess = true;
        localStorage.removeItem(`avatarHash:${host}`);
        localStorage.removeItem(`avatarFileId:${host}`);
        setServerProfiles(prev => ({
          ...prev,
          [host]: {
            ...prev[host],
            avatarFileId: null,
            avatarUrl: null,
            avatarWorn: null,
          },
        }));
        // Removing means going back to the owl the nickname draws, so a designed
        // look left behind would survive it.
        sockets[host]?.emit("profile:update", { avatarWorn: null });
        sockets[host]?.emit("avatar:updated");
        sockets[host]?.emit("members:fetch");
      });

      if (!anySuccess) {
        console.warn("[Avatar] remove failed:", failed);
        toast.error("Your avatar couldn't be removed. Try again in a moment.");
        return;
      }

      if (hosts.length === serverHosts.length) {
        await setAvatarFile(null);
        setAvatarDataUrl(null);
      }

      if (failed.length > 0) {
        toast.error(`Avatar removed, but ${failed.length} of your ${hosts.length} servers still show the old one.`);
      } else {
        toast.success("Avatar removed");
      }
    } finally {
      setRemoving(false);
    }
  };

  const handleSaveNickname = (name: string, hosts: string[]) => {
    setNickname(name);
    hosts.forEach(host => {
      sockets[host]?.emit("profile:update", { nickname: name });
      setServerProfiles(prev => ({
        ...prev,
        [host]: {
          ...prev[host],
          nickname: name,
        },
      }));
    });
  };

  const [cropping, setCropping] = useState<{ file: File; hosts: string[] } | null>(null);
  const storedCard = useStoredCard();
  const { resolvedAppearance } = useTheme();

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !(file.type.startsWith("image/") || VIDEO_AVATAR_TYPES.includes(file.type))) {
      e.target.value = "";
      return;
    }

    const action = pendingActionRef.current;
    const hosts = action.host ? [action.host] : serverHosts;
    e.target.value = "";
    // A still picture is framed first; GIFs, animated WebP and video go up as they are.
    if (await isStillPicture(file)) return setCropping({ file, hosts });
    // A picture somebody picked, so any designed look is being replaced.
    await processAndUpload(file, hosts, null);
  };

  const triggerFilePick = (host: string | null) => {
    pendingActionRef.current = { type: "pick", host };
    fileInputRef.current?.click();
  };

  /* Asks first, since a picture is no longer the only kind of avatar. The host is
     remembered across both dialogs, decided by whichever avatar was clicked. */
  const [choosingFor, setChoosingFor] = useState<string | null | undefined>(undefined);
  const [designingFor, setDesigningFor] = useState<string | null | undefined>(undefined);
  /* An owl from a gryt://owl link opens in the designer, and is only worn on "Use this owl". */
  const [sharedWorn, setSharedWorn] = useState<string | undefined>(undefined);
  const sharedOwl = useSharedLook().owl;
  useEffect(() => {
    if (!sharedOwl) return;
    setSharedWorn(takeSharedLook("owl"));
    setDesigningFor(null);
  }, [sharedOwl]);

  const handleUseOwl = async (png: Blob, worn: string, host: string | null) => {
    setDesigningFor(undefined);
    setSharedWorn(undefined);
    setChoosingFor(undefined);
    const file = new File([png], "avatar.png", { type: "image/png" });
    await processAndUpload(file, host ? [host] : serverHosts, worn);
  };

  /* The video goes to servers that take one and its still to the rest. The server it came from already has it. */
  const copyVideoAvatar = async (sourceHost: string, fileId: string, hosts: string[]) => {
    const video = await fetchVideoAvatar(sourceHost, fileId);
    const targets = hosts.filter((h) => h !== sourceHost);
    const takes = targets.filter((h) => serverDetailsList?.[h]?.server_info?.video_profiles === true);
    const rest = targets.filter((h) => !takes.includes(h));
    if (takes.length) await processAndUpload(video, takes, null);
    if (rest.length) await processAndUpload(await posterOfVideo(video), rest, null);
    if (!targets.length) toast("That server is the only one you're on, so there's nowhere to copy it to.");
  };

/**
   * Owls and pictures are one job: a designed owl is a PNG plus the string that
   * draws it. The nickname is left alone, being per-server for a reason.
   */
  const handleSyncFromServer = async (sourceHost: string) => {
    if (syncing || uploading || removing) return;
    if (connectedHosts.length === 0) return;

    const profile = serverProfiles[sourceHost];
    const worn = profile?.avatarWorn ?? null;
    const source = profile?.avatarUrl;

    if (!source) {
      toast.error("Nothing to copy: this server has no avatar of its own yet.");
      return;
    }

    setSyncing(true);
    try {
      if (profile.avatarVideo && profile.avatarFileId && !worn) {
        await copyVideoAvatar(sourceHost, profile.avatarFileId, connectedHosts);
        return;
      }
      const response = await fetch(freshUploadsFileUrl(source));
      if (!response.ok) {
        throw new Error(`the server answered ${response.status}`);
      }

      const file = await asUploadableAvatar(await response.blob());

      // Including the server it came from: one path rather than two, and it
      // settles a copy that is out of date with its own worn string.
      await processAndUpload(file, connectedHosts, worn);
    } catch (error) {
      toast.error(
        `Could not copy that avatar: ${error instanceof Error ? error.message : "unknown error"}`,
      );
    } finally {
      setSyncing(false);
    }
  };

  const handleSyncToAll = async () => {
    if (syncing || connectedHosts.length === 0) return;
    setSyncing(true);

    try {
      const hosts = connectedHosts;

      // Sent even when null: a server still holding a look this account dropped
      // is exactly the disagreement the button exists to settle.
      const worn = getStoredWorn();
      hosts.forEach(host => {
        sockets[host]?.emit("profile:update", { nickname, avatarWorn: worn });
        setServerProfiles(prev => ({
          ...prev,
          [host]: { ...prev[host], nickname, avatarWorn: worn },
        }));
      });

      // This device only keeps a video avatar's still; a server holding the video sends the real thing.
      const videoSource = worn ? undefined : hosts.find((h) => {
        const p = serverProfiles[h];
        return p?.avatarVideo && p.avatarFileId && p.avatarFileId === localStorage.getItem(`avatarFileId:${h}`);
      });
      const videoFileId = videoSource ? serverProfiles[videoSource]?.avatarFileId : undefined;
      const stored = userId ? await getStoredAvatar(userId).catch(() => null) : null;
      if (videoSource && videoFileId) {
        await copyVideoAvatar(videoSource, videoFileId, hosts);
      } else if (stored?.blob) {
        const minMax = getAvatarMaxBytes(hosts);
        let uploadFile: Blob = stored.blob;

        if ((stored.mime || "").toLowerCase() !== "image/gif") {
          try {
            const compressed = await compressStaticAvatarToLimit(stored.blob as File, { maxBytes: minMax, sizePx: 256 });
            if (compressed instanceof Blob) uploadFile = compressed;
          } catch { /* use original */ }
        }

        const [results, uploadHash] = await Promise.all([
          Promise.allSettled(hosts.map(h => uploadAvatarToHost(h, uploadFile))),
          getAvatarHash(uploadFile).catch(() => null),
        ]);

        let avatarFailed = 0;
        results.forEach((r, idx) => {
          const host = hosts[idx];
          if (r.status !== "fulfilled") {
            avatarFailed++;
            return;
          }
          const { avatarFileId } = r.value;
          if (avatarFileId) {
            localStorage.setItem(`avatarFileId:${host}`, avatarFileId);
            if (uploadHash) localStorage.setItem(`avatarHash:${host}`, uploadHash);
            setServerProfiles(prev => ({
              ...prev,
              [host]: {
                ...prev[host],
                avatarFileId,
                avatarUrl: getUploadsFileUrl(host, avatarFileId),
              },
            }));
          }
          sockets[host]?.emit("avatar:updated");
          sockets[host]?.emit("members:fetch");
        });

        if (avatarFailed > 0) {
          toast.error(`Synced, but avatar failed on ${avatarFailed}/${hosts.length} server${hosts.length > 1 ? "s" : ""}`);
        } else {
          toast.success(`Profile synced to ${hosts.length} server${hosts.length > 1 ? "s" : ""}`);
        }
      } else {
        // No avatar here means none anywhere: syncing only the nickname made
        // "sync" quietly mean "sync some of it".
        const results = await Promise.allSettled(hosts.map(h => removeAvatarFromHost(h)));

        let removeFailed = 0;
        results.forEach((r, idx) => {
          const host = hosts[idx];
          if (r.status !== "fulfilled") {
            removeFailed++;
            return;
          }
          localStorage.removeItem(`avatarFileId:${host}`);
          localStorage.removeItem(`avatarHash:${host}`);
          setServerProfiles(prev => ({
            ...prev,
            [host]: { ...prev[host], avatarFileId: null, avatarUrl: null },
          }));
          sockets[host]?.emit("avatar:updated");
          sockets[host]?.emit("members:fetch");
        });

        if (removeFailed > 0) {
          toast.error(`Synced, but the avatar could not be cleared on ${removeFailed}/${hosts.length} server${hosts.length > 1 ? "s" : ""}`);
        } else {
          toast.success(`Profile synced to ${hosts.length} server${hosts.length > 1 ? "s" : ""}`);
        }
      }
    } catch {
      toast.error("Sync failed");
    } finally {
      setSyncing(false);
    }
  };

  const initial = nickname?.[0]?.toUpperCase() || "?";

  const allServerAvatarUrl = avatarDataUrl;

  // Re-read rather than held: every path that changes it already re-renders this
  // screen through `uploading` or `removing`.
  const storedWorn = getStoredWorn();

  // One list, rendered two ways. Built here rather than inline so the tabs and
  // the select cannot drift apart on what a server is called.
  const serverTabs = [
    { label: "All Servers", value: "all" },
    ...serverHosts.map((host) => ({
      label:
        serverDetailsList?.[host]?.server_info?.name ||
        servers[host]?.name ||
        host,
      value: host,
    })),
  ];

  return (
    <SettingsContainer>
      <h2 className="text-lg">
        Profile
      </h2>

      {serverHosts.length > 0 && (
        <div className="flex justify-center" style={{ paddingTop: 4, paddingBottom: 4 }}>
          {/* The tab row does not wrap or scroll, so past a handful of servers
              the names on the end run off the edge of the panel and cannot be
              reached at all. A select holds any number of them in the width of
              one control, so the tabs stay for the case they suit and hand over
              once they stop fitting. */}
          {serverHosts.length >= SERVERS_BEFORE_DROPDOWN ? (
            <Select
              value={selectedTab}
              onValueChange={(v) => setSelectedTab(String(v))}
              placeholder="Which server"
              options={serverTabs}
            />
          ) : (
            <Tabs value={selectedTab} onValueChange={(v) => setSelectedTab(String(v))}>
              <Tabs.List aria-label="Which server">
                {serverTabs.map((tab) => (
                  <Tabs.Tab key={tab.value} value={tab.value}>
                    {tab.label}
                  </Tabs.Tab>
                ))}
                <Tabs.Indicator />
              </Tabs.List>
            </Tabs>
          )}
        </div>
      )}

      {selectedTab === "all" ? (
        <>
          <ProfileEditor
            nickname={nickname}
            avatarUrl={allServerAvatarUrl}
            generatedAvatarUrl={resolveAvatarSrc(undefined, nickname)}
            worn={storedWorn}
            initial={initial}
            uploading={uploading}
            removing={removing}
            onSaveNickname={(name) => handleSaveNickname(name, serverHosts)}
            onPickAvatar={() => setChoosingFor(null)}
            onRemoveAvatar={() => handleRemoveAvatar(serverHosts)}
            serverLabel={serverHosts.length > 0 ? "Changes apply to all servers" : undefined}
          />
          {connectedHosts.length > 0 && (
            <div className="flex justify-center" style={{ paddingTop: 4 }}>
              <Button size="small"
                disabled={syncing || uploading || removing}
                onClick={handleSyncToAll}
              >
                <PiArrowsClockwiseFill size={16} style={syncing ? { animation: "spin 1s linear infinite" } : undefined} />
                {syncing ? "Syncing..." : "Sync to all servers"}
              </Button>
            </div>
          )}
        </>
      ) : (
        (() => {
          const host = selectedTab;
          const profile = serverProfiles[host];
          const serverNickname = profile?.nickname || nickname;
          // Signed again, since the profile keeps the link from when it was set.
          const serverAvatarUrl = (profile?.avatarUrl && freshUploadsFileUrl(profile.avatarUrl)) || allServerAvatarUrl;
          const serverInitial = serverNickname?.[0]?.toUpperCase() || "?";
          const serverName = serverDetailsList?.[host]?.server_info?.name || servers[host]?.name || host;

          /* `avatarUrl` is null on a server never given one of its own, where the
             button would copy the account default onto itself. */
          const canCopyOutward =
            connectedHosts.length > 1 && Boolean(profile?.avatarUrl);

          return (
            <>
              <ProfileEditor
                nickname={serverNickname}
                avatarUrl={serverAvatarUrl}
                generatedAvatarUrl={resolveAvatarSrc(undefined, serverNickname)}
                worn={profile?.avatarWorn ?? storedWorn}
                initial={serverInitial}
                uploading={uploading}
                removing={removing}
                onSaveNickname={(name) => handleSaveNickname(name, [host])}
                onPickAvatar={() => setChoosingFor(host)}
                onRemoveAvatar={() => handleRemoveAvatar([host])}
                serverLabel={serverName}
                scopedToServer={serverName}
              />
              {canCopyOutward && (
                <div className="flex flex-col items-center gap-1" style={{ paddingTop: 4 }}>
                  <Button
                    size="small"
                    disabled={syncing || uploading || removing}
                    onClick={() => void handleSyncFromServer(host)}
                  >
                    <PiArrowsClockwiseFill
                      size={16}
                      style={syncing ? { animation: "spin 1s linear infinite" } : undefined}
                    />
                    {syncing ? "Copying..." : "Use this avatar everywhere"}
                  </Button>
                  <span className="text-xs text-gryt-muted">
                    Your name on each server stays as it is.
                  </span>
                </div>
              )}
            </>
          );
        })()
      )}

      {/* After the name and picture, which are what somebody opens Profile for (GRYT-1776). */}
      <ActivityField />
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <span className="text-base font-bold">What you&rsquo;re playing</span>
          <span className="text-xs text-gryt-muted">
            Two ways to show it: games that report it themselves, and programs you add by hand.
          </span>
        </div>
        <RichPresenceSettings />
        <WatchedPrograms />
      </div>

      {userId && (
        <div className="flex items-center justify-center gap-1" style={{ marginTop: "auto", paddingTop: 16 }}>
          <span className="text-xs" style={{ fontFamily: "var(--code-font-family)", userSelect: "all" }}>
            {userId}
          </span>
          <Tooltip title={copied ? "Copied!" : "Copy User ID"}>
            <IconButton tone="ghost" size="xsmall"
              style={{ flexShrink: 0 }}
              onClick={() => {
                navigator.clipboard.writeText(userId).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }, () => toast.error("Failed to copy"));
              }}
            >
              {copied ? <PiCheck size={12} /> : <PiCopyFill size={12} />}
            </IconButton>
          </Tooltip>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept={serverHosts.some((h) => serverDetailsList?.[h]?.server_info?.video_profiles === true)
          ? "image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
          : "image/png,image/jpeg,image/webp,image/gif"}
        style={{ display: "none" }}
        onChange={handleFileChange}
      />

      <PictureCropDialog
        file={cropping?.file ?? null}
        shape={AVATAR_SHAPE}
        onDone={(cropped) => {
          const target = cropping;
          setCropping(null);
          if (cropped && target) void processAndUpload(cropped, target.hosts, null);
        }}
        preview={(src) => (
          <MemberCardView name={nickname} avatarSrc={src} status="online" profile={storedCard ?? EMPTY_CARD} owlHex={generatedAvatarColor(nickname, null) ?? "#7c5cff"} seedKey={nickname} appearance={resolvedAppearance} />
        )}
      />

      <AvatarChoiceDialog
        nickname={nickname}
        onDesign={() => setDesigningFor(choosingFor)}
        onOpenChange={(next) => {
          if (!next) setChoosingFor(undefined);
        }}
        /* Said rather than hidden: an option that is gone reads as a broken build
           where a refusal with a reason reads as a rule. */
        onUpload={() => {
          const target = choosingFor ?? null;
          const hosts = target ? [target] : serverHosts;
          if (hosts.length > 0 && !hosts.some(mayUploadPicture)) {
            toast.error(
              hosts.length === 1
                ? "This server does not let you upload a picture. Designing an owl still works."
                : "None of your servers let you upload a picture. Designing an owl still works.",
            );
            return;
          }
          triggerFilePick(target);
        }}
        open={choosingFor !== undefined}
      />

      <OwlDesignerDialog
        initialWorn={sharedWorn}
        nickname={nickname}
        onOpenChange={(next) => {
          if (!next) {
            setDesigningFor(undefined);
            setSharedWorn(undefined);
          }
        }}
        onSave={(png, worn) => void handleUseOwl(png, worn, designingFor ?? null)}
        open={designingFor !== undefined}
        // A link that shows this owl, and previews as it when pasted somewhere (GRYT-1673).
        shareLink={(worn) => `https://ui.gryt.chat/avatars?${new URLSearchParams({ name: nickname, worn })}`}
        saving={uploading}
      />
    </SettingsContainer>
  );
}
