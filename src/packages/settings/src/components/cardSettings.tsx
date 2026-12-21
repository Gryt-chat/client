import { Avatar, Button, CardIcon, Checkbox, CopyCardLink, createGrytTheme, Dialog, GrytProvider, grytTheme, grytThemeToOptions, MemberCardEditor, MemberItem, seedFromId, TextField, Toggle, ToggleGroup } from "@gryt/ui";
import { UserCircle } from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";

import {
  generatedAvatarColor,
  getOwnServerUserId,
  getServerAccessToken,
  getServerHttpBase,
  getStoredWorn,
  getUploadsFileUrl,
  resolveAvatarSrc,
  useCustomThemes,
  useTheme,
} from "@/common";
import { useSettings } from "@/settings";
import { useServerManagement, useSockets } from "@/socket";

import type { RichActivity } from "../../../../lib/richActivity";
import { takeSharedLook, useSharedLook } from "../../../../lib/sharedLook";
import { useCardEmojiGroups } from "../../../socket/src/components/memberCard/cardEmojiGroups";
import { MemberCardView } from "../../../socket/src/components/memberCard/MemberCardView";
import { useRowCard } from "../../../socket/src/components/memberCard/rowCard";
import type { MemberInfo } from "../../../socket/src/components/MemberSidebar";
import { type CardPreset, forgetCardPreset, saveCardPreset, useCardPresets } from "../../../socket/src/lib/memberCard/cardPresets";
import {
  cardUpdatePayload,
  EMPTY_CARD,
  isDefaultCard,
  setStoredCard,
  useStoredCard,
} from "../../../socket/src/lib/memberCard/cardStore";
import {
  BIO_MAX,
  type CardProfile,
  cardText,
  decodeCardStyle,
  PRONOUNS_MAX,
  STATUS_LINE_MAX,
} from "../../../socket/src/lib/memberCard/cardStyle";
import { BANNER_SHAPE, CARD_BANNER_SHAPE, isStillPicture } from "./bannerCrop";
import { CardPresetTile } from "./CardPresetTile";
import { bestSize } from "./pictureCrop";
import { PictureCropDialog } from "./PictureCropDialog";
import { SettingGroup, SettingsContainer } from "./settingsComponents";

/** A game for the preview when you are not playing one, so the band can be seen. */
const SAMPLE_GAME: RichActivity = {
  type: "playing",
  name: "Minecraft",
  appId: "1402418491272986635",
  details: "Harbourtown SMP",
  state: "Survival",
  party: { size: 2, max: 8 },
  startedAt: Date.now() - (23 * 60 + 41) * 1000,
};


async function sendBanner(host: string, file: File | null): Promise<void> {
  const token = getServerAccessToken(host);
  if (!token) throw new Error("not signed in there");
  const form = new FormData();
  if (file) form.append("file", file, file.name || "banner");
  const r = await fetch(`${getServerHttpBase(host)}/api/uploads/banner`, {
    method: file ? "POST" : "DELETE",
    headers: { Authorization: `Bearer ${token}` },
    body: file ? form : undefined,
  });
  if (r.status === 404) throw new Error("this server can't take a banner yet");
  if (!r.ok) {
    const body = await r.text().catch(() => "");
    let message: unknown;
    try {
      message = (JSON.parse(body) as { message?: unknown } | null)?.message;
    } catch {
      message = undefined;
    }
    throw new Error(typeof message === "string" && message.trim() ? message.trim() : `the server refused it (HTTP ${r.status})`);
  }
}

function bannerHint(videoHosts: number, allHosts: number): string {
  if (videoHosts === 0) return "Pictures only: none of your servers takes a video banner.";
  if (videoHosts < allHosts) {
    return `A video banner goes to the ${videoHosts} of your servers that take one. The others keep the banner they have.`;
  }
  return "A picture or a short video. A video plays silently, up to ten seconds.";
}

export function CardSettings() {
  const stored = useStoredCard();
  const { sockets, serverProfiles, serverDetailsList, memberLists } = useSockets();
  const { servers } = useServerManagement();
  const { nickname, avatarDataUrl, gameCard } = useSettings();
  const { activeTheme } = useCustomThemes();
  const { resolvedAppearance } = useTheme();
  const emojiGroups = useCardEmojiGroups();

  const hosts = Object.keys(servers);
  const connected = hosts.filter((h) => sockets[h]?.connected);

  /* What you have: this device's copy, or what a server holds for you on a new device. */
  const fromServer = hosts.map((h) => serverProfiles[h]?.card).find((c) => c && !isDefaultCard(c));
  const saved = stored ?? fromServer ?? EMPTY_CARD;
  const [draft, setDraft] = useState<CardProfile>(saved);
  const [playing, setPlaying] = useState(true);
  const [stage, setStage] = useState<"light" | "dark">(resolvedAppearance);
  const [refusals, setRefusals] = useState<Record<string, string>>({});

  /* Refusals come back per server, so they are shown per server rather than as a toast. */
  useEffect(() => {
    const off = connected.map((host) => {
      const socket = sockets[host];
      const onError = (message: unknown) => {
        if (typeof message === "string") setRefusals((prev) => ({ ...prev, [host]: message }));
      };
      socket?.on("profile:error", onError);
      return () => socket?.off("profile:error", onError);
    });
    return () => off.forEach((fn) => fn());
  }, [connected.join(" "), sockets]); // eslint-disable-line react-hooks/exhaustive-deps

  /*
   * The one setting with a Save button: every change was an update to each server, and a
   * few quick picks ran into the server's limit of ten card updates in ten seconds.
   */
  const commit = (next: CardProfile) => setDraft(next);
  const cardDirty = JSON.stringify(cardUpdatePayload(draft)) !== JSON.stringify(cardUpdatePayload(saved));

  /** `banner` is what this Save sent: a file, null for removed, undefined for untouched. */
  const saveCard = (banner: Blob | null | undefined) => {
    setStoredCard(draft);
    void saveCardPreset(draft.cardStyle, banner);
    setRefusals({});
    const payload = cardUpdatePayload(draft);
    for (const host of Object.keys(sockets)) {
      if (sockets[host]?.connected) sockets[host]?.emit("profile:update", payload);
    }
  };

  const style = draft.cardStyle;
  const bannerWhere = style.bannerSize === "card" ? "A picture behind your whole card" : "A picture across the top of your card";
  /* A banner framed for the band is too short to fill the whole card, so switching offers to pick it again. */
  const changeStyle = (next: typeof style) => {
    commit({ ...draft, cardStyle: next });
    if (next.bannerSize !== "card" || style.bannerSize === "card" || !bannerUrl) return;
    toast((t) => (
      <span>
        Your banner was framed for the top of the card.{" "}
        <button
          type="button"
          className="gryt-link cursor-pointer border-0 bg-transparent p-0"
          onClick={() => {
            toast.dismiss(t.id);
            bannerInput.current?.click();
          }}
        >
          Pick a picture for the whole card
        </button>
      </span>
    ), { duration: 8000 });
  };
  const presets = useCardPresets();

  /* A link from somebody, or from the card builder: shown in the editor, and only kept on Save. */
  const showShared = (text: string): boolean => {
    const next = decodeCardStyle(text);
    if (!next) return false;
    setDraft((d) => ({ ...d, cardStyle: next }));
    setEditing(true);
    return true;
  };
  const pasteLink = () => {
    void navigator.clipboard.readText().then(
      (text) => {
        if (!showShared(text)) toast.error("There's no card in what you copied. Copy a card link first.");
      },
      () => toast.error("Gryt couldn't read the clipboard."),
    );
  };
  const shared = useSharedLook().card;
  useEffect(() => {
    if (!shared) return;
    const text = takeSharedLook("card");
    if (text && !showShared(text)) toast.error("That link had no card in it.");
  }, [shared]);

  const text = (key: "bio" | "pronouns" | "statusLine", max: number) => ({
    value: draft[key] ?? "",
    maxLength: max,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setDraft({ ...draft, [key]: e.target.value }),
    onBlur: () => setDraft({ ...draft, [key]: cardText(draft[key], max) }),
  });

  /* Only where you hold `upload_banner_image`; a server that doesn't say is left out. */
  const mayUpload = (host: string) => {
    const info = serverDetailsList[host]?.server_info;
    const permissions = info?.permissions;
    if (!Array.isArray(permissions)) return false;
    if (permissions.includes("upload_banner_image")) return true;
    return !info?.permission_catalogue?.includes("upload_banner_image") && permissions.includes("upload_avatar_image");
  };
  const bannerHosts = connected.filter(mayUpload);
  const videoBannerHosts = bannerHosts.filter((h) => serverDetailsList[h]?.server_info?.video_profiles === true);
  const [bannerPreview, setBannerPreview] = useState<string | null>();
  const [pendingBanner, setPendingBanner] = useState<File | null>();
  const [editing, setEditing] = useState(false);
  const [bannerBusy, setBannerBusy] = useState(false);
  const [cropping, setCropping] = useState<File | null>(null);
  const bannerInput = useRef<HTMLInputElement>(null);
  const serverBanner = useMemo(() => {
    for (const host of connected) {
      const me = memberLists[host]?.find((m) => m.serverUserId === getOwnServerUserId(host));
      if (me?.bannerFileId) return getUploadsFileUrl(host, me.bannerFileId);
    }
    return null;
  }, [connected.join(" "), memberLists]); // eslint-disable-line react-hooks/exhaustive-deps
  const serverBannerIsVideo = useMemo(() => {
    for (const host of connected) {
      const me = memberLists[host]?.find((m) => m.serverUserId === getOwnServerUserId(host));
      if (me?.bannerFileId) return !!me.bannerVideo;
    }
    return false;
  }, [connected.join(" "), memberLists]); // eslint-disable-line react-hooks/exhaustive-deps
  const bannerUrl = bannerPreview === undefined ? serverBanner : bannerPreview;
  // A picked file says its own type; the server's says it in the member list.
  const isVideoBanner = bannerPreview === undefined ? serverBannerIsVideo : Boolean(pendingBanner?.type.startsWith("video/"));
  const bannerType: "image" | "video" = isVideoBanner ? "video" : "image";
  const dirty = cardDirty || pendingBanner !== undefined;

  const changeBanner = (file: File | null) => {
    if (bannerPreview?.startsWith("blob:")) URL.revokeObjectURL(bannerPreview);
    setBannerPreview(file ? URL.createObjectURL(file) : null);
    setPendingBanner(file);
  };

  /* A preset kept from before banners were saved leaves the banner as it is. */
  const pickPreset = (preset: CardPreset) => {
    setDraft({ ...draft, cardStyle: preset.style });
    if (preset.banner) changeBanner(new File([preset.banner], "banner", { type: preset.banner.type }));
    else if (preset.banner === null && bannerUrl) changeBanner(null);
  };

  const save = async () => {
    const sent = pendingBanner;
    setBannerBusy(true);
    const results = pendingBanner === undefined
      ? []
      // A video only goes where it is taken; the other servers keep the banner they have.
      : await Promise.allSettled(
        (pendingBanner?.type.startsWith("video/") ? videoBannerHosts : bannerHosts).map((h) => sendBanner(h, pendingBanner)),
      );
    setBannerBusy(false);
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    if (results.length > 0 && failed.length === results.length) {
      toast.error(`Couldn't ${pendingBanner ? "upload" : "remove"} the banner: ${failed[0]?.reason?.message ?? "no server took it"}`);
      return;
    }
    if (pendingBanner !== undefined) {
      setPendingBanner(undefined);
      for (const h of bannerHosts) sockets[h]?.emit("avatar:updated");
    }
    saveCard(sent);
    toast.success(failed.length ? `Card saved, but ${failed.length} server${failed.length > 1 ? "s" : ""} refused the banner` : "Card saved");
  };

  const worn = getStoredWorn();
  const owlHex = generatedAvatarColor(nickname, worn) ?? "#7c5cff";
  // Your id on the first server you're on seeds a scatter pattern, as it does on your card there.
  const seedKey = (connected[0] && getOwnServerUserId(connected[0])) || nickname;
  const seed = seedFromId(seedKey);
  const preview = (appearance: "light" | "dark") => (
    <GrytProvider
      className="flex flex-col gap-2 bg-gryt-bg p-4 text-gryt-muted"
      theme={createGrytTheme(grytThemeToOptions(activeTheme ?? grytTheme, appearance))}
    >
            <MemberCardView
        name={nickname}
        avatarSrc={resolveAvatarSrc(avatarDataUrl, nickname, worn)}
        status="online"
        profile={draft}
        owlHex={owlHex}
        bannerUrl={bannerUrl}
        bannerType={bannerType}
        game={playing ? gameCard ?? SAMPLE_GAME : null}
        appearance={appearance}
        seedKey={seedKey}
        worn={worn}
      >
        {/* What other people get, drawn but not pressable: this card is yours. */}
        <div className="gmc-acts" aria-hidden="true">
          <span className="gmc-ib"><CardIcon.chat /></span>
          <span className="gmc-ib"><CardIcon.friend /></span>
          <span className="gmc-ib quiet"><CardIcon.at /></span>
          {worn && <span className="gmc-ib quiet"><CardIcon.copy /></span>}
          <span className="sp" />
          <span className="gmc-ib danger"><CardIcon.flag /></span>
          <span className="gmc-ib quiet"><CardIcon.more /></span>
        </div>
        <details className="gmc-who" aria-hidden="true">
          <summary tabIndex={-1} onClick={(e) => e.preventDefault()}>
            Who they are <CardIcon.caret />
          </summary>
        </details>
      </MemberCardView>
      <span className="mt-2 text-[11px] font-bold tracking-wider uppercase">In the member list</span>
      <RowPreview nickname={nickname} cardStyle={draft.cardStyle} worn={worn} seedKey={seedKey} avatarSrc={resolveAvatarSrc(avatarDataUrl, nickname, worn)} host={connected[0] ?? ""} />
    </GrytProvider>
  );

  const refused = Object.entries(refusals);

  /* Mounted once for every tab, so the Whole card prompt on the Colour tab can open it too. */
  const bannerPicker = (
    <>
    <input
      ref={bannerInput}
      type="file"
      accept={videoBannerHosts.length > 0 ? "image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm" : "image/png,image/jpeg,image/webp,image/gif"}
      style={{ display: "none" }}
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        void isStillPicture(file).then((still) => (still ? setCropping(file) : changeBanner(file)));
      }}
    />
    <PictureCropDialog
      file={cropping}
      shape={style.bannerSize === "card" ? CARD_BANNER_SHAPE : BANNER_SHAPE}
      preview={(src) => (
        <MemberCardView name={nickname} avatarSrc={resolveAvatarSrc(avatarDataUrl, nickname, worn)} status="online" profile={draft} owlHex={owlHex} bannerUrl={src} bannerType="image" appearance={resolvedAppearance} seedKey={seedKey} worn={worn} />
      )}
      onDone={(cropped) => {
        setCropping(null);
        if (cropped) changeBanner(cropped);
      }}
    />
    </>
  );

  const about = (
    <>
      <SettingGroup title="Pronouns" description="Shown under your name.">
        <TextField placeholder="she/her, they/them…" {...text("pronouns", PRONOUNS_MAX)} />
      </SettingGroup>

      <SettingGroup title="Bio" description={`A line or two about you. Up to ${BIO_MAX} characters.`}>
        <TextField multiline minRows={2} placeholder="Mostly on after nine." {...text("bio", BIO_MAX)} />
      </SettingGroup>

      <SettingGroup title="Status line" description="Shown in the band on your card when you aren't playing anything.">
        <TextField placeholder="Around tonight for co-op." {...text("statusLine", STATUS_LINE_MAX)} />
      </SettingGroup>

      {bannerHosts.length > 0 && (
        <SettingGroup
          title="Banner"
          description={
            bannerHosts.length === connected.length
              ? `${bannerWhere}. Everywhere else your pattern shows instead.`
              : `${bannerWhere}, on the ${bannerHosts.length} of your servers that let you upload. The others show your pattern.`
          }
        >
          <span className="text-xs text-gryt-muted">
            {bannerHint(videoBannerHosts.length, bannerHosts.length)} {bestSize(style.bannerSize === "card" ? CARD_BANNER_SHAPE : BANNER_SHAPE)}
          </span>
          <div className="flex flex-wrap gap-2">
            <Button size="small" disabled={bannerBusy} onClick={() => bannerInput.current?.click()}>
              {bannerUrl ? "Change banner" : "Upload a banner"}
            </Button>
            {bannerUrl && (
            <Button size="small" tone="neutral" disabled={bannerBusy} onClick={() => changeBanner(null)}>
                Remove banner
              </Button>
            )}
          </div>
        </SettingGroup>
      )}
    </>
  );

  return (
    <SettingsContainer>
      <div className="flex flex-col gap-1">
        <h2 className="text-lg">Edit my card</h2>
        <span className="text-xs text-gryt-muted">
          The card people see when they hover your name. It's the same on every server you're on.
        </span>
      </div>

      <div className="flex flex-wrap items-start gap-6">
        <div className="overflow-hidden rounded-(--gryt-radius-lg) border border-gryt-border" style={{ flex: "0 1 352px", maxWidth: "100%" }}>
          {preview(stage)}
        </div>
        <div className="flex flex-col gap-2" style={{ flex: "1 1 200px" }}>
          <span className="text-xs text-gryt-muted">
            Colours, patterns, banner, bio and styles, with your card beside you the whole time.
          </span>
          <div>
            <Button size="small" onClick={() => setEditing(true)}>Open the card editor</Button>
          </div>
        </div>
      </div>

      <Dialog.Root open={editing} onOpenChange={(open) => setEditing(open)}>
        <Dialog.Portal>
          <Dialog.Backdrop />
          {/* Laid out like the owl designer: panes on the left, the card on the right, nothing long to scroll. */}
          <Dialog.Popup className="flex h-[min(46rem,calc(100dvh-2rem))] w-[64rem] max-w-[calc(100vw-2rem)] flex-col overflow-x-hidden p-0">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gryt-border px-4 py-3">
              <Dialog.Title className="text-lg">Edit my card</Dialog.Title>
              <div className="flex flex-wrap items-center gap-2">
                {dirty && <span className="text-xs text-gryt-muted">Not saved yet</span>}
                <CopyCardLink style={style} link={(code) => `https://ui.gryt.chat/card${code ? `?${code}` : ""}`} />
                <Button size="small" tone="neutral" onClick={pasteLink}>
                  Paste link
                </Button>
                <Button size="small" tone="neutral" disabled={!dirty} onClick={() => {
                  setDraft(saved);
                  if (bannerPreview?.startsWith("blob:")) URL.revokeObjectURL(bannerPreview);
                  setBannerPreview(undefined);
                  setPendingBanner(undefined);
                }}>
                  Undo changes
                </Button>
                <Button size="small" disabled={!dirty || bannerBusy} onClick={() => void save()}>
                  Save
                </Button>
                <Dialog.Close render={<Button size="small" tone="neutral" />}>Close</Dialog.Close>
              </div>
            </div>
            <div className="@container flex min-h-0 flex-1 flex-col overflow-y-auto">
              <div className="flex min-h-0 flex-1 @max-3xl:flex-col">
                <MemberCardEditor
                  value={style}
                  onChange={changeStyle}
                  owlHex={owlHex}
                  nickname={nickname}
                  worn={worn}
                  seed={seed}
                  appearance={stage}
                  bannerUrl={bannerUrl}
                  avatarUrl={resolveAvatarSrc(avatarDataUrl, nickname, worn)}
                  emojiGroups={emojiGroups}
                  panes={[{ value: "about", label: "About you", icon: <UserCircle weight="fill" size={16} />, content: about }]}
                />
                <figure className="m-0 flex shrink-0 flex-col gap-3 border-gryt-border bg-gryt-surface p-4 @max-3xl:border-t @3xl:w-[24rem] @3xl:border-l">
                  <figcaption className="flex flex-wrap items-center justify-between gap-3 text-xs font-bold text-gryt-muted">
                    <ToggleGroup
                      value={[stage]}
                      onValueChange={(v) => setStage(v[0] === "light" || v[0] === "dark" ? v[0] : stage)}
                      aria-label="Preview on"
                    >
                      <Toggle value="light" size="small">Light app</Toggle>
                      <Toggle value="dark" size="small">Dark app</Toggle>
                    </ToggleGroup>
                    <label className="flex items-center gap-2 font-normal text-gryt-text">
                      <Checkbox checked={playing} onCheckedChange={(on) => setPlaying(on === true)} />
                      {gameCard ? "Show your game" : "With a game"}
                    </label>
                  </figcaption>
                  <div className="overflow-hidden rounded-(--gryt-radius-lg) border border-gryt-border">{preview(stage)}</div>
                  {presets.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                      <span className="text-[0.65rem] font-semibold tracking-wider text-gryt-muted uppercase">Used before</span>
                      <div className="flex flex-wrap gap-2">
                        {presets.map((preset) => (
                          <CardPresetTile key={preset.id} preset={preset} onPick={() => pickPreset(preset)} onForget={() => void forgetCardPreset(preset.id)} />
                        ))}
                      </div>
                    </div>
                  )}
                  {refused.length > 0 && (
                    <div className="flex flex-col gap-1 text-xs text-gryt-danger">
                      {refused.map(([host, message]) => (
                        <span key={host}>
                          {servers[host]?.name || host}: {message}
                        </span>
                      ))}
                    </div>
                  )}
                </figure>
              </div>
            </div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
      {bannerPicker}
    </SettingsContainer>
  );
}

/** Your row in the member list, drawn from the card as the list draws it: colours and pattern, not the picture. */
function RowPreview({ nickname, cardStyle, worn, seedKey, avatarSrc, host }: { nickname: string; cardStyle: unknown; worn: string | null; seedKey: string; avatarSrc?: string; host: string }) {
  const member: MemberInfo = { serverUserId: seedKey, nickname, cardStyle, avatarWorn: worn, status: "online", isMuted: false, isDeafened: false, color: "", isConnectedToVoice: false, hasJoinedChannel: false, streamID: "" };
  const card = useRowCard(member, host);
  return (
    <div className="w-60 max-w-full" aria-hidden="true">
      <MemberItem card={card} name={nickname} avatar={<Avatar size="small" fallback={nickname[0]} src={avatarSrc} />} />
    </div>
  );
}
