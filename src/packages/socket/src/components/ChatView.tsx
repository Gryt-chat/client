import { Menu, Tooltip } from "@gryt/ui";
import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Socket } from "socket.io-client";

import type { SealDecision } from "@/common";
import { getServerAccessToken, getSuppressEveryone, getUploadsFileUrl, resolveAvatarSrc, subscribeToPrefs, useTheme, useThreadMentions, useThreadUnread } from "@/common";
import { nameTagsFor } from "@/lib/nameTags";
import { useSettings } from "@/settings";

import { PiArchiveFill, PiArrowDownBold, PiChatsTeardropFill, PiChatTeardropTextFill, PiCloudArrowUpFill, PiDotsThreeBold, PiMagnifyingGlassBold, PiProhibitFill, PiRobotFill, PiShieldCheckFill, PiSpeakerHighFill } from "../../../../lib/icons";
import { registerThreadCloser, setThreadExpanded, useThreadExpanded } from "../hooks/openThreadMemory";
import { draftKey, returnDraft, type ReturnedDraft, saveDraftToDisk, takeReturnedDraft, useReturnedDraft } from "../hooks/returnedDrafts";
import { muteLiftsAt, useTextMute } from "../hooks/textMute";
import { useChatActions } from "../hooks/useChatActions";
import { useChatScroll } from "../hooks/useChatScroll";
import type { HistoryWindowControls } from "../hooks/useHistoryWindow";
import { useJumpToMessage } from "../hooks/useJumpToMessage";
import { useServerPermissions } from "../hooks/usePermissions";
import { usePins } from "../hooks/usePins";
import { usePosterVars } from "../hooks/usePosterVars";
import { useSockets } from "../hooks/useSockets";
import { useThreads } from "../hooks/useThreads";
import { useTypingIndicator } from "../hooks/useTypingIndicator";
import { encryptedSince, noteEncrypted, useMarksHidden } from "../lib/unencryptedMarks";
import type { MlsAction } from "../mls/useMlsConversation";
import { fetchCustomEmojis, getCustomEmojis, onCustomEmojisChange, setCustomEmojis } from "../utils/emojiData";
import { SEARCH_SHORTCUT } from "../utils/messageSearch";
import type { NewPoll } from "../utils/polls";
import type { CustomEmojiEntry } from "../utils/remarkEmoji";
import { mentionsViewer } from "../utils/webhookCards";
import { ChannelPoster } from "./ChannelPoster";
import type { ChatEditorHandle } from "./ChatEditor";
import { ChatEditorBar } from "./ChatEditorBar";
import { MessageSkeleton, WelcomeMessage } from "./ChatMessage";
import type { ChatMessage } from "./chatUtils";
import { buildMessageMap, buildMessageMetadata, getReplyPreview, SYSTEM_SENDER_ID } from "./chatViewHelpers";
import { CloudWelcome } from "./CloudWelcome";
import { ConfirmDialog } from "./ConfirmDialog";
import { DirectMessagePrivacyNotice } from "./DirectMessagePrivacyNotice";
import { DiscordOffer } from "./DiscordOffer";
import { EmojiText } from "./EmojiText";
import { ForumView } from "./ForumView";
import { ImageLightbox, type LightboxGallery } from "./ImageLightbox";
import { LocalHistoryProblem } from "./LocalHistoryProblem";
import { readableRoleColor } from "./memberGroups";
import type { MemberInfo } from "./MemberSidebar";
import type { MentionMember } from "./MentionAutocomplete";
import { MentionViewerContext } from "./mentionViewerContext";
import { MessageRow } from "./MessageRow";
import { MlsNoticeLine } from "./MlsNoticeLine";
import { PinsButton } from "./PinsButton";
import { PollDialog } from "./PollDialog";
import { StorageFull } from "./StorageFull";
import { ThreadPanel } from "./ThreadPanel";
import { TypingIndicator } from "./TypingIndicator";

/** Room for the 160ms fade in style.css to start late on a busy frame and still finish. */
const MESSAGE_ENTER_MS = 600;

function placeholderFor(s: {
  offlineLine: string | undefined;
  planLine: string | undefined;
  voiceTextHidden: boolean | undefined;
  mayRead: boolean | undefined;
  maySend: boolean | undefined;
  waitSeconds: number | null | undefined;
  channelName: string | undefined;
  dm: boolean;
  inClear: boolean | undefined;
}): string {
  if (s.offlineLine) return s.offlineLine;
  if (s.planLine) return s.planLine;
  /* A placeholder, so short. The notice in the body says why. */
  if (s.voiceTextHidden) return "Can't chat here right now";
  if (!s.mayRead) return "This channel is not readable with your role.";
  if (!s.maySend) return READ_ONLY_LINE;
  if (s.waitSeconds) return `Please wait ${s.waitSeconds} seconds...`;
  if (!s.channelName) return "Chat with your friends!";
  if (!s.dm) return `Message #${s.channelName}`;
  return `Message ${s.channelName}${s.inClear ? " (not encrypted)" : ""}`;
}

/* The poster behind the header, with the words on frosted pills: 82% panel and a blur keeps 4.5:1 over pure white.
   Radii nest inside the panel: 12 px in, then 4 px in. As tall as the plain header: its 28 px line, 12 px and the rule. */
const STRIP_STYLE: React.CSSProperties = {
  position: "relative", marginBottom: 16, padding: 4, minHeight: 41, borderRadius: "calc(var(--gryt-radius-xl) - 12px)",
};
const PILL_STYLE: React.CSSProperties = {
  position: "relative", minWidth: 0, padding: "2px 14px", borderRadius: "calc(var(--gryt-radius-xl) - 16px)",
  background: "color-mix(in oklab, var(--gryt-neutral-3) 82%, transparent)", backdropFilter: "blur(8px)",
};

/** Only the poster's two layers: the card's `--gryt-*` overrides would restyle the header's buttons. */
function stripLayers(vars: React.CSSProperties): React.CSSProperties {
  const v = vars as Record<string, string>;
  return { "--poster-bg": v["--poster-bg"], "--pat-img": v["--pat-img"] } as React.CSSProperties;
}

function HeaderGlyph({ forum, automated, voice, color }: { forum: boolean; automated: boolean | undefined; voice: boolean; color?: string | null }) {
  const style = { color: color ?? "var(--gryt-neutral-11)", flexShrink: 0 };
  if (forum) return <PiChatsTeardropFill size={18} style={style} />;
  if (automated) return <PiRobotFill size={18} style={style} />;
  return voice ? <PiSpeakerHighFill size={18} style={style} /> : <PiChatTeardropTextFill size={18} style={style} />;
}

export type { AttachmentMeta, ChatMessage, Reaction } from "./chatUtils";

/** What a DM on MLS adds: the line above the composer, and deleting over MLS. */
export interface MlsView {
  notice: string | null;
  /** The composer waits: the mode isn't known yet, or MLS refused it. */
  held: boolean;
  remove: (messageId: string) => void;
  /** Adds or takes off this person's reaction, over MLS. */
  react: (messageId: string, emoji: string) => void;
  /** The server takes the reporter's copy of an MLS message. */
  reportsTaken: boolean;
  /** This device's history won't open. Says why, with a retry and the way out. */
  archiveFailed: boolean;
  /** Buttons for the notice line: ask again to be added, link this device. */
  actions?: MlsAction[];
  /** This server still has an older device's key, and this device holds the account's. */
}

/** Where the composer would be, for somebody who may read a channel and not post. */
const READ_ONLY_LINE = "You can read here, but not post.";

export const ChatView = memo(({
  chatMessages,
  conversationKey,
  canSend,
  sendChat,
  editMessage,
  currentUserId,
  currentUserNickname,
  socketConnection,
  serverHost,
  memberList,
  isBlocked,
  channelName,
  automated,
  layout,
  forumTags,
  poster,
  posterTopic,
  channelColor,
  channelType,
  conversationKind = "channel",
  sealing,
  mls,
  serverName,
  headerAction,
  headerLead,
  headerDetail,
  headerIcon,
  headerSubtitle,
  hidePins = false,
  moreMenu,
  underHeader,
  discordOfferHost,
  cloudWelcomeHost,
  planLine,
  isOwner,
  flush,
  isRateLimited,
  rateLimitCountdown,
  canViewVoiceChannelText,
  isVoiceChannelTextChat,
  isLoadingMessages,
  restoreText,
  clearRestoreText,
  canDeleteAny,
  maxFileSize,
  onLoadOlder,
  isLoadingOlder,
  hasOlderMessages,
  historyWindow,
  threadBeside = false,
  onSearch,
  pendingJump,
  offlineLine,
}: {
  chatMessages: ChatMessage[];
  conversationKey?: string;
  /** Opens the search palette; no button without it (GRYT-1738). */
  onSearch?: () => void;
  /** A search hit to scroll to once its conversation has loaded. `nonce` lets the same message be picked twice. */
  pendingJump?: { conversationId: string; messageId: string; nonce: number; reply?: boolean } | null;
  /** The server dropped: the box says so and takes nothing until it's back (GRYT-1751). */
  offlineLine?: string;
  canSend: boolean;
  sendChat: (text: string, files: File[], replyToMessageId?: string) => void;
  editMessage?: (messageId: string, conversationId: string, newText: string) => void;
  currentUserId?: string;
  currentUserNickname?: string;
  socketConnection?: Socket | null;
  serverHost?: string;
  memberList?: Record<string, MemberInfo>;
  /** `chatMessages` arrives filtered, but the thread panel's come from
      `useThreads` in here and never did. */
  isBlocked?: (serverUserId: string) => boolean;
  channelName?: string;
  channelType?: "text" | "voice";
  /** An automated channel: only bots and the system post, so the composer is locked. GRYT-982. */
  automated?: boolean;
  /** A forum channel shows a topic index instead of a chat stream. GRYT-981 Stage 2. */
  layout?: "chat" | "forum";
  forumTags?: import("@/settings/src/types/server").ForumTag[];
  /** Drawn above the first message once nothing older is left to load, and behind the header. */
  poster?: import("@/settings/src/types/server").ChannelPoster | null;
  /** Tints the header's channel icon. */
  channelColor?: string | null;
  posterTopic?: string;
  /** A direct message reads differently: no `#`, and its own empty state. */
  conversationKind?: "channel" | "dm";
  /** Absent on a channel, which is never encrypted and needs no note. */
  sealing?: SealDecision;
  mls?: MlsView;
  serverName?: string;
  /** A slot rather than a named button: the DM view puts "start a group" here
      and a channel puts nothing. */
  headerAction?: React.ReactNode;
  /** Before the icon. The tiny window's direct messages put the way back to the list here. */
  headerLead?: React.ReactNode;
  /** Beside the name. A direct message puts the server it's on here. */
  headerDetail?: React.ReactNode;
  /** In place of the channel-type icon: a DM's face, say. */
  headerIcon?: React.ReactNode;
  /** A second line under the name, which puts the name in a column with it. */
  headerSubtitle?: React.ReactNode;
  /** Pinned messages live somewhere else, as in a DM's info panel. */
  hidePins?: boolean;
  /** Menu items behind a ⋯ after the pins. Search stays a button beside them (GRYT-1770). */
  moreMenu?: React.ReactNode;
  /** A slot rather than the panel, because this is the same component for a DM
      and knows nothing about servers. */
  underHeader?: React.ReactNode;
  /** The owner's server: an empty channel offers to bring a Discord server. */
  discordOfferHost?: string;
  /** The owner's first open of a new Gryt Cloud server. */
  cloudWelcomeHost?: string;
  /** A read-only Gryt Cloud server says so in the composer. */
  planLine?: string;
  isOwner?: boolean;
  /** In the tiny window the conversation is the window, and a rounded corner
      against the window's own reads as something clipped. */
  flush?: boolean;
  isRateLimited?: boolean;
  rateLimitCountdown?: number;
  canViewVoiceChannelText?: boolean;
  isVoiceChannelTextChat?: boolean;
  isLoadingMessages?: boolean;
  restoreText?: string | null;
  clearRestoreText?: () => void;
  canDeleteAny?: boolean;
  maxFileSize?: number | null;
  onLoadOlder?: () => void;
  isLoadingOlder?: boolean;
  hasOlderMessages?: boolean;
  /** History opened at an old message, with the present further down (GRYT-1686). */
  historyWindow?: HistoryWindowControls;
  /** Whether an open thread shares the pane with the conversation, or takes it. */
  threadBeside?: boolean;
}) => {
  const { chatMediaVolume, setChatMediaVolume, blurProfanity, smileyConversion, disabledSmileys } = useSettings();
  const editorRef = useRef<ChatEditorHandle>(null);
  /* Its own handle: sharing the channel's would show a half-typed channel draft
     in the thread, and sending from either would clear both. */
  const threadEditorRef = useRef<ChatEditorHandle>(null);

  /* Its own, for the same reason: sharing would put "replying to…" above the box
     you are not typing in. */
  const [threadReplyingTo, setThreadReplyingTo] = useState<ChatMessage | null>(null);
  const [threadEditing, setThreadEditing] = useState<ChatMessage | null>(null);

  const handleThreadReply = useCallback((m: ChatMessage) => {
    setThreadEditing(null);
    setThreadReplyingTo(m);
    requestAnimationFrame(() => threadEditorRef.current?.focus());
  }, []);

  const startThreadEditing = useCallback((m: ChatMessage) => {
    if (!m.text) return;
    setThreadReplyingTo(null);
    setThreadEditing(m);
  }, []);

  /* After the render that opens editing: this composer's callback identity
     changes with `threadEditing`, so the editor remounts and loses a frame. */
  useEffect(() => {
    if (threadEditing?.text) threadEditorRef.current?.setContent(threadEditing.text);
  }, [threadEditing]);

  const cancelThreadEditing = useCallback(() => {
    setThreadEditing(null);
    threadEditorRef.current?.clear();
  }, []);
  const [isDragOver, setIsDragOver] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{ src: string; alt?: string; gallery?: LightboxGallery } | null>(null);
  const [pollOpen, setPollOpen] = useState(false);
  const dragCounterRef = useRef(0);

  const {
    scrollRef,
    handleScroll,
    farFromBottom,
    newBelow,
    jumpToPresent,
    leaveBottom,
    forceScrollToBottomRef,
    seenMessageIdsRef,
    newMessageMarkerId,
  } = useChatScroll(
    chatMessages,
    conversationKey,
    hasOlderMessages,
    isLoadingOlder,
    onLoadOlder,
    useMemo(
      () => historyWindow && { hasNewer: historyWindow.hasNewer, loading: historyWindow.loadingNewer, load: historyWindow.loadNewer },
      [historyWindow],
    ),
  );
  /** When each row first appeared, so its fade survives the re-renders that follow (GRYT-1786). */
  const enteringRef = useRef<Map<string, number>>(new Map());

  // Threads live here so both the desktop and mobile chat views get them for
  // free — the socket, conversation and member list are all already in hand.
  const threads = useThreads(socketConnection ?? null, conversationKey ?? "", serverHost, currentUserId, currentUserNickname);
  const isForum = layout === "forum" && conversationKind !== "dm";
  const pins = usePins(socketConnection, conversationKey ?? "", serverHost);
  // The server's rule: manage_messages in a channel, anyone in a DM.
  const mayPin = conversationKind === "dm" || !!canDeleteAny;

  /* thread:status:set is the author's or a moderator's. Everyone else got the
     button and a refusal, so they do not get the button (GRYT-1389). */
  const maySetThreadStatus =
    (!!currentUserId && threads.open?.thread.created_by === currentUserId) || !!canDeleteAny;

  /* The same filter `chatMessages` arrived with: a thread's messages are fetched
     here rather than upstream, so a blocked sender still turned up. */
  const visibleThreadMessages = useMemo(
    () =>
      isBlocked
        ? (threads.open?.messages ?? []).filter((m) => !isBlocked(m.sender_server_id))
        : threads.open?.messages ?? [],
    [threads.open?.messages, isBlocked],
  );

  const {
    replyingTo,
    editingMessage,
    pendingDeleteMessage,
    setPendingDeleteMessage,
    cancelReply,
    handleReaction,
    handleReply,
    handleReport,
    requestDelete,
    confirmDelete,
    startEditing,
    cancelEditing,
    handleArrowUpEmpty,
    handleEditorSend,
    scrollToMessage,
  } = useChatActions({
    chatMessages,
    socketConnection,
    currentUserId,
    serverHost,
    canDeleteAny,
    canSend,
    isRateLimited,
    sendChat,
    editMessage,
    deleteMls: mls?.remove,
    reactMls: mls?.react,
    editorRef,
    forceScrollToBottomRef,
  });

  // The channel's rows, which pins and reply quotes point into. The thread panel keeps scrollToMessage.
  const jumpToMessage = useJumpToMessage({
    chatMessages,
    conversationKey,
    hasOlderMessages,
    isLoadingOlder,
    onLoadOlder,
    scrollToMessage,
    leaveBottom,
    openAt: historyWindow?.openAt,
  });

  const jumpedNonce = useRef<number | null>(null);
  useEffect(() => {
    if (!pendingJump || pendingJump.nonce === jumpedNonce.current) return;
    if (pendingJump.conversationId !== conversationKey || isLoadingMessages) return;
    // Until the new channel's own rows arrive, a jump would page through the old one's.
    if (chatMessages.length > 0 && chatMessages[0].conversation_id !== conversationKey) return;
    jumpedNonce.current = pendingJump.nonce;
    jumpToMessage(pendingJump.messageId);
    const target = pendingJump.reply ? chatMessages.find((m) => m.message_id === pendingJump.messageId) : undefined;
    if (target) handleReply(target);
  }, [pendingJump, conversationKey, isLoadingMessages, chatMessages, jumpToMessage, handleReply]);

  const returnToPresent = useCallback(() => {
    historyWindow?.returnToPresent();
    jumpToPresent();
  }, [historyWindow, jumpToPresent]);

  /* The server deletes a root's whole thread with it, so the confirm has to
     count the replies going too rather than say "this message" (GRYT-1389). */
  const deleteReplyCount =
    pendingDeleteMessage && !pendingDeleteMessage.thread_id
      ? threads.summaries[pendingDeleteMessage.message_id]?.reply_count ?? 0
      : 0;
  const deleteDescription =
    deleteReplyCount > 0
      ? `This deletes the message and the ${deleteReplyCount} ${deleteReplyCount === 1 ? "reply" : "replies"} in its thread. You can't undo it.`
      : "This deletes the message for everyone. You can't undo it.";

  const { typingUsers, emitTyping, emitStopTyping } = useTypingIndicator(
    socketConnection ?? null,
    conversationKey ?? "",
  );

  /* Two instances rather than one that knows about both, so neither has to
     filter the other's list out. */
  const {
    typingUsers: threadTypingUsers,
    emitTyping: emitThreadTyping,
    emitStopTyping: emitThreadStopTyping,
  } = useTypingIndicator(
    socketConnection ?? null,
    conversationKey ?? "",
    threads.open?.thread.thread_id ?? null,
  );

  /* Subscribed here rather than in MessageRow, whose memoisation a hook down
     there would defeat every time any thread moved. */
  const { threadUnreadCount } = useThreadUnread();
  const { threadMentionCount } = useThreadMentions();
  const threadCountsFor = useCallback(
    (threadId: string | undefined) =>
      threadId
        ? {
          unread: threadUnreadCount(serverHost ?? "", threadId),
          mentions: threadMentionCount(serverHost ?? "", threadId),
        }
        : { unread: 0, mentions: 0 },
    [threadUnreadCount, threadMentionCount, serverHost],
  );

  // ── Custom emoji ──────────────────────────────────────────────
  const [customEmojiList, setCustomEmojiList] = useState<CustomEmojiEntry[]>([]);

  const syncCustomEmojiList = useCallback(() => {
    const emojis = getCustomEmojis();
    setCustomEmojiList(
      emojis.flatMap((e) => (e.url ? [{ name: e.name, url: e.url }] : [])),
    );
  }, []);

  useEffect(() => {
    if (!serverHost) return;
    let cancelled = false;
    fetchCustomEmojis(serverHost).then((emojis) => {
      if (cancelled) return;
      // Null is a refused read. Leave whatever is already stored rather than
      // blanking the emoji in messages on screen.
      if (emojis) setCustomEmojis(emojis, serverHost);
    });
    return () => { cancelled = true; };
  }, [serverHost]);

  useEffect(() => {
    return onCustomEmojisChange(syncCustomEmojiList);
  }, [syncCustomEmojiList]);

  // ── Drag & drop ───────────────────────────────────────────────
  const handleViewDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    dragCounterRef.current++;
    if (e.dataTransfer.types.includes("Files")) setIsDragOver(true);
  }, []);

  const handleViewDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    dragCounterRef.current--;
    if (dragCounterRef.current === 0) setIsDragOver(false);
  }, []);

  const handleViewDragOver = useCallback((e: React.DragEvent) => { e.preventDefault(); }, []);

  // Capture phase: a drop on the message box is taken by the editor, which stops propagation.
  const clearDragOver = useCallback(() => {
    dragCounterRef.current = 0;
    setIsDragOver(false);
  }, []);

  const handleViewDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    const files = e.dataTransfer?.files;
    if (!files || files.length === 0) return;
    editorRef.current?.addFiles(files);
  }, []);

  useEffect(() => {
    if (restoreText && editorRef.current) {
      editorRef.current.setContent(restoreText);
      editorRef.current.focus();
      clearRestoreText?.();
    }
  }, [restoreText, clearRestoreText]);

  // A send that failed, or was called off, comes back to the box it was typed in.
  const channelDraftKey = serverHost && conversationKey ? draftKey(serverHost, conversationKey) : "";
  const channelDraft = useReturnedDraft(channelDraftKey);
  // Read as it changes: by the time a switch unmounts the view, the editor's ref is gone.
  const latestDraft = useRef<ReturnedDraft | null>(null);
  useEffect(() => {
    if (!channelDraft || !editorRef.current) return;
    const editor = editorRef.current;
    const draft = takeReturnedDraft(channelDraftKey);
    if (!draft) return;
    const files = [...editor.getFiles(), ...draft.files];
    editor.restore(draft);
    // Noted whole: the files reach the editor's state a render later, and a switch before then lost them.
    latestDraft.current = { text: editor.getMarkdown().trim(), files };
  }, [channelDraft, channelDraftKey]);

  const openThreadId = threads.open?.thread.thread_id;
  const threadDraftKey = serverHost && conversationKey && openThreadId ? draftKey(serverHost, conversationKey, openThreadId) : "";
  const threadDraft = useReturnedDraft(threadDraftKey);
  useEffect(() => {
    if (!threadDraft || !threadEditorRef.current) return;
    const draft = takeReturnedDraft(threadDraftKey);
    if (draft) threadEditorRef.current.restore(draft);
  }, [threadDraft, threadDraftKey]);

  /* A resize swaps this whole view out for the other layout's, and both editors
     go with it. Hand what is in them back the way a cancelled send does. */
  const stashDraftsRef = useRef<() => void>(() => {});
  stashDraftsRef.current = () => {
    const stash = (key: string, editor: ChatEditorHandle | null) => {
      const text = editor?.getMarkdown().trim() ?? "";
      const files = editor?.getFiles() ?? [];
      if (key && (text || files.length > 0)) returnDraft(key, { text, files });
    };
    // The channel's own box is stashed by the effect below, which also runs on unmount.
    stash(threadDraftKey, threadEditorRef.current);
  };
  /* A layout effect, not a passive one: React has already detached the editor's
     ref by the time a passive cleanup for a deleted tree runs. */
  useLayoutEffect(() => () => stashDraftsRef.current(), []);

  /* Each channel and DM keeps its own unsent message (GRYT-1841). Leaving one puts what's
     in the box aside for it; arriving takes that channel's back through the effect above. */
  const keepsOnDisk = conversationKind !== "dm";
  const editingRef = useRef(editingMessage);
  editingRef.current = editingMessage;
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const noteDraft = useCallback(() => {
    const editor = editorRef.current;
    // An edit in progress is somebody else's text, not a draft.
    if (!editor || editingRef.current) return;
    const draft = { text: editor.getMarkdown().trim(), files: editor.getFiles() };
    latestDraft.current = draft;
    if (!keepsOnDisk || !channelDraftKey) return;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void saveDraftToDisk(channelDraftKey, draft), 500);
  }, [keepsOnDisk, channelDraftKey]);
  useLayoutEffect(() => {
    latestDraft.current = null;
    // A box kept across the switch still holds the last channel's words.
    editorRef.current?.clear();
    return () => {
      clearTimeout(saveTimer.current);
      const draft = latestDraft.current;
      if (!channelDraftKey || !draft) return;
      if (keepsOnDisk) void saveDraftToDisk(channelDraftKey, draft);
      returnDraft(channelDraftKey, draft);
    };
  }, [channelDraftKey, keepsOnDisk]);

  /* Escape and the × both come through here. A half-written reply waits for
     this thread instead of going with the panel (GRYT-1387). */
  const closeThread = useCallback(() => {
    const editor = threadEditorRef.current;
    const text = editor?.getMarkdown().trim() ?? "";
    const files = editor?.getFiles() ?? [];
    if (threadDraftKey && (text || files.length > 0)) {
      returnDraft(threadDraftKey, { text, files });
      editor?.clear();
    }
    threads.closeThread();
  }, [threadDraftKey, threads]);

  const threadExpanded = useThreadExpanded();
  useEffect(() => {
    registerThreadCloser(closeThread);
    return () => registerThreadCloser(null);
  }, [closeThread]);

  // ── Sender helpers ────────────────────────────────────────────
  const getSenderName = useCallback((msg: ChatMessage): string => {
    const fromList = memberList?.[msg.sender_server_id]?.nickname;
    if (fromList) return fromList;
    return msg.sender_nickname || "Unknown User";
  }, [memberList]);

  /* Their app deciding it cannot encrypt to us. We only see our own half of the
     decision, so the newest message they sent is the only evidence (GRYT-1124). */
  const peerInClear = useMemo(() => {
    if (conversationKind !== "dm" || sealing?.kind !== "seal") return null;
    for (let i = chatMessages.length - 1; i >= 0; i--) {
      const message = chatMessages[i];
      if (message.sender_server_id === currentUserId || message.sender_server_id === SYSTEM_SENDER_ID) continue;
      return message.sealed || message.mls ? null : getSenderName(message);
    }
    return null;
  }, [chatMessages, conversationKind, currentUserId, getSenderName, sealing?.kind]);

  const getSenderAvatarUrl = useCallback((msg: ChatMessage): string | undefined => {
    const fileId = memberList?.[msg.sender_server_id]?.avatarFileId || msg.sender_avatar_file_id;
    // A video avatar's file can't be drawn as an image, so it shows its still, like the member list.
    const still = memberList?.[msg.sender_server_id]?.avatarVideo ? { thumb: true } : undefined;
    const uploaded = fileId && serverHost ? getUploadsFileUrl(serverHost, fileId, still) : undefined;
    // From the member list, never the message: a message carries the avatar its
    // sender had, and a look is drawn live.
    const worn = memberList?.[msg.sender_server_id]?.avatarWorn;
    // The same id the member list uses, so the faces agree. Webhooks are excluded:
    // a generated face is wrong for something that is not a person.
    if (msg.sender_server_id?.startsWith("webhook:")) return uploaded;
    return resolveAvatarSrc(uploaded, getSenderName(msg), worn);
  }, [memberList, serverHost, getSenderName]);

  const mentionMembers = useMemo(() => {
    if (!memberList) return [];
    const tags = nameTagsFor(memberList);
    return Object.values(memberList).map((m) => ({
      nickname: m.nickname,
      serverUserId: m.serverUserId,
      tag: tags.get(m.serverUserId),
      avatarUrl: resolveAvatarSrc(
        m.avatarFileId && serverHost ? getUploadsFileUrl(serverHost, m.avatarFileId, { thumb: true }) : undefined,
        m.nickname,
        m.avatarWorn,
      ) ?? null,
      fallbackAvatarUrl: resolveAvatarSrc(undefined, m.nickname, m.avatarWorn) ?? null,
    }));
  }, [memberList, serverHost]);

  const memberNicknames = useMemo(
    () => mentionMembers.map((m) => m.nickname),
    [mentionMembers],
  );

  // A read-only role still sees every message; the compose box is what goes.
  // Read here, because the role list also feeds the name colours below.
  const { canIn, knows, roles, roleIds: myRoleIds } = useServerPermissions(serverHost || "");
  const { serverDetailsList } = useSockets();
  const suppressEveryone = useSyncExternalStore(
    subscribeToPrefs,
    () => getSuppressEveryone(serverHost || ""),
    () => getSuppressEveryone(serverHost || ""),
  );
  const mentionViewer = useMemo(() => {
    const names = new Map(
      Object.entries(serverDetailsList).map(([h, d]) => [h, new Map((d?.channels ?? []).map((c) => [c.id, c.name]))]),
    );
    return {
      host: serverHost ?? null,
      meId: currentUserId,
      roleIds: myRoleIds,
      suppressEveryone,
      massAllowed: conversationKind !== "dm",
      roles: new Map(roles.map((r) => [r.id, { name: r.name, color: r.color }])),
      channelName: (id: string, host: string | null) => names.get(host ?? serverHost ?? "")?.get(id) ?? null,
      member: (id: string) => memberList?.[id],
    };
  }, [serverDetailsList, serverHost, currentUserId, myRoleIds, suppressEveryone, conversationKind, roles, memberList]);

  const massViewer = mentionViewer.massAllowed ? mentionViewer : undefined;

  /* What @ and # offer. An older server has no Mention everyone, so it offers
     neither @everyone nor roles, and the server has the final say anyway. */
  const mayMentionEveryone =
    conversationKind !== "dm" && knows("mention_everyone") && canIn(conversationKey, "mention_everyone");
  const composerMentions = useMemo<MentionMember[]>(() => {
    if (conversationKind === "dm" || !knows("mention_everyone")) return mentionMembers;
    const extras: MentionMember[] = [];
    if (mayMentionEveryone) {
      extras.push(
        { kind: "everyone", nickname: "everyone", serverUserId: "@everyone", hint: "Everyone who can read this channel" },
        { kind: "here", nickname: "here", serverUserId: "@here", hint: "Everyone online right now" },
      );
    }
    for (const r of roles) {
      if (!mayMentionEveryone && !r.mentionable) continue;
      extras.push({ kind: "role", nickname: r.name, serverUserId: `role:${r.id}`, roleId: r.id, color: r.color, hint: "Role" });
    }
    return [...mentionMembers, ...extras];
  }, [conversationKind, knows, mayMentionEveryone, mentionMembers, roles]);
  const [massSend, setMassSend] = useState<{ here: boolean; send: () => void } | null>(null);
  const massReach = useMemo(() => {
    const others = Object.values(memberList ?? {}).filter((m) => m.serverUserId !== currentUserId);
    return { all: others.length, online: others.filter((m) => m.status !== "offline").length };
  }, [memberList, currentUserId]);
  const confirmMassMention = useMemo(
    () => (mayMentionEveryone
      ? (text: string, send: () => void) => {
        const here = !/(^|\s)@everyone\b/.test(text);
        if ((here ? massReach.online : massReach.all) === 0) send();
        else setMassSend({ here, send });
      }
      : undefined),
    [mayMentionEveryone, massReach],
  );
  const composerChannels = useMemo<MentionMember[]>(
    () =>
      (serverDetailsList[serverHost ?? ""]?.channels ?? []).map((c) => ({
        kind: "channel",
        nickname: c.name,
        serverUserId: `channel:${c.id}`,
        channelId: c.id,
      })),
    [serverDetailsList, serverHost],
  );
  // This channel's answer, or the server-wide one where the server sent none.
  const mayHere = useCallback(
    (permission: string) => canIn(conversationKey, permission),
    [canIn, conversationKey],
  );
  const { resolvedAppearance } = useTheme();

  /** The same map and `readableRoleColor` the member sidebar builds: a name in
      green there and white here reads as a bug in whichever you saw second. */
  const roleColors = useMemo(() => {
    const map = new Map<string, string | undefined>();
    for (const role of roles) {
      map.set(role.id, readableRoleColor(role.color, resolvedAppearance));
    }
    return map;
  }, [roles, resolvedAppearance]);

  // ── Message metadata ──────────────────────────────────────────
  const messageMetadata = useMemo(
    () => buildMessageMetadata(chatMessages, newMessageMarkerId, currentUserId, getSenderName, getSenderAvatarUrl, memberList, roleColors),
    [chatMessages, newMessageMarkerId, currentUserId, getSenderName, getSenderAvatarUrl, memberList, roleColors],
  );

  const messageMap = useMemo(() => buildMessageMap(chatMessages), [chatMessages]);


  const onLightboxOpen = useCallback((src: string, alt?: string, gallery?: LightboxGallery) => {
    setLightboxImage({ src, alt, gallery });
  }, []);
  /* `buildMessageMetadata` is a pure pass over an ordered array, since grouping
     needs neighbours, so the root goes in front and the result is keyed after. */
  const threadMessages = useMemo(
    () =>
      threads.open?.root
        ? [threads.open.root, ...visibleThreadMessages]
        : visibleThreadMessages,
    [threads.open?.root, visibleThreadMessages],
  );

  const threadMetaById = useMemo(() => {
    const metas = buildMessageMetadata(
      threadMessages,
      null,
      currentUserId,
      getSenderName,
      getSenderAvatarUrl,
      memberList,
      roleColors,
    );
    const byId = new Map<string, (typeof metas)[number]>();
    threadMessages.forEach((m, i) => {
      const meta = metas[i];
      if (meta) byId.set(m.message_id, meta);
    });
    return byId;
  }, [threadMessages, currentUserId, getSenderName, getSenderAvatarUrl, memberList, roleColors]);

  const renderThreadMessage = useCallback(
    (m: ChatMessage) => {
      const meta = threadMetaById.get(m.message_id);
      if (!meta) return null;
      /* A reply in a thread points at another thread message, which the channel's
         map does not hold. Thread first, then fall back for the root. */
      const replyOriginal = m.reply_to_message_id
        ? threadMessages.find((t) => t.message_id === m.reply_to_message_id) ??
          messageMap.get(m.reply_to_message_id) ?? m.reply_original
        : undefined;
      return (
        <MessageRow
          message={m}
          meta={meta}
          replyPreviewText={
            m.reply_to_message_id ? getReplyPreview(replyOriginal ?? null, 100, mentionViewer.channelName) : null
          }
          isMentioned={mentionsViewer(m, currentUserId, massViewer)}
          customEmojiList={customEmojiList}
          memberNicknames={memberNicknames}
          blurProfanity={blurProfanity}
          smileyConversion={smileyConversion}
          disabledSmileys={disabledSmileys}
          serverHost={serverHost}
          currentUserId={currentUserId}
          currentUserNickname={currentUserNickname}
          canDeleteAny={!!canDeleteAny}
          chatMediaVolume={chatMediaVolume}
          memberList={memberList}
          setChatMediaVolume={setChatMediaVolume}
          onReaction={handleReaction}
          onReply={handleThreadReply}
          onEdit={startThreadEditing}
          onReport={handleReport}
          onDelete={requestDelete}
          scrollToMessage={scrollToMessage}
          onLightboxOpen={onLightboxOpen}
          /* No onStartThread: a thread cannot hang off a message already in one,
             and the server refuses it. */
        />
      );
    },
    [
      threadMetaById,
      threadMessages,
      messageMap,
      mentionViewer.channelName,
      currentUserId,
      massViewer,
      customEmojiList,
      memberNicknames,
      blurProfanity,
      smileyConversion,
      disabledSmileys,
      serverHost,
      currentUserNickname,
      canDeleteAny,
      chatMediaVolume,
      memberList,
      setChatMediaVolume,
      handleReaction,
      handleThreadReply,
      startThreadEditing,
      handleReport,
      requestDelete,
      scrollToMessage,
      onLightboxOpen,
    ],
  );

  /* A mute is the server's, not the channel's, so it covers the thread panel
     and every other conversation on the same host (GRYT-1400). */
  const textMute = useTextMute(serverHost);
  const muteLine = textMute && (textMute.until ? `You’re muted on this server until ${muteLiftsAt(textMute.until)}.` : "You’re muted on this server.");

  // The channel's answer alone, so an allow here works for a role that cannot
  // post elsewhere (GRYT-1418). A mute is on top, and server-wide.
  const mayPost = mayHere("send_messages");
  const maySend = mayPost && !textMute;
  const mayRead = mayHere("read_messages");
  const offersPolls = conversationKind !== "dm" && maySend && !!serverDetailsList[serverHost ?? ""]?.server_info?.polls;
  const postPoll = useCallback((poll: NewPoll) => {
    const accessToken = getServerAccessToken(serverHost ?? "");
    if (!socketConnection || !accessToken || !conversationKey) return;
    socketConnection?.emit("chat:send", { conversationId: conversationKey, accessToken, poll });
  }, [socketConnection, serverHost, conversationKey]);

  const renderThreadComposer = useCallback(
    () => (
      <ChatEditorBar
        replyingTo={threadReplyingTo}
        editingMessage={threadEditing}
        editorRef={threadEditorRef}
        placeholder={mayPost ? "Reply to thread…" : READ_ONLY_LINE}
        disabled={!maySend}
        allowFiles={mayHere("attach_files")}
        maxFileSize={maxFileSize}
        memberList={composerMentions}
        channelList={composerChannels}
        getSenderName={getSenderName}
        onCancelReply={() => setThreadReplyingTo(null)}
        onCancelEditing={cancelThreadEditing}
        onSend={(markdown, files) => {
          if (threadEditing) {
            // Optional on the props, and absent where editing is not offered.
            editMessage?.(threadEditing.message_id, threadEditing.conversation_id, markdown);
            cancelThreadEditing();
            return;
          }
          threads.sendReply(markdown, files, threadReplyingTo?.message_id);
          setThreadReplyingTo(null);
        }}
        /* Up-arrow-to-edit scans the channel's messages, so in here it opens the
           wrong one. */
        onArrowUpEmpty={() => {}}
        onTyping={emitThreadTyping}
        onStopTyping={emitThreadStopTyping}
        serverHost={serverHost}
      />
    ),
    [maySend, mayPost, mayHere, maxFileSize, composerMentions, composerChannels, getSenderName, threads, emitThreadTyping, emitThreadStopTyping, serverHost, threadReplyingTo, threadEditing, cancelThreadEditing, editMessage],
  );


  /* Board 5: a DM that will go out in the clear says so in the box, which is red. */
  const inClear = conversationKind === "dm" && sealing?.kind === "plaintext" && !mls?.held;
  const marksHidden = useMarksHidden(serverHost, conversationKey);

  /* Seen switching to encrypted by itself while open: a line in the chat says so from then on. */
  const lastSealing = useRef(sealing?.kind);
  useEffect(() => {
    const was = lastSealing.current;
    lastSealing.current = sealing?.kind;
    if (conversationKind === "dm" && serverHost && conversationKey && was === "plaintext" && sealing?.kind === "seal") {
      noteEncrypted(serverHost, conversationKey);
    }
  }, [sealing?.kind, conversationKind, serverHost, conversationKey]);
  const sealedFrom = conversationKind === "dm" && serverHost && conversationKey ? encryptedSince(serverHost, conversationKey) : null;

  const editorPlaceholder = placeholderFor({
    offlineLine,
    planLine,
    voiceTextHidden: !canViewVoiceChannelText && isVoiceChannelTextChat,
    mayRead,
    maySend,
    waitSeconds: isRateLimited ? rateLimitCountdown : 0,
    channelName,
    dm: conversationKind === "dm",
    inClear,
  });

  const editorDisabled = !!offlineLine || !!planLine || (!canViewVoiceChannelText && isVoiceChannelTextChat) || !maySend || !mayRead || !!mls?.held;

  const showVoiceDisabled = !canViewVoiceChannelText && isVoiceChannelTextChat;
  const showMessages = mayRead && !showVoiceDisabled && !isLoadingMessages && chatMessages.length > 0;
  const strip = poster && poster.layout !== "quiet" && conversationKind === "channel" ? poster : null;
  const stripVars = usePosterVars(strip, channelName ?? "");
  const posterHere = poster && conversationKind === "channel" && channelName
    ? <ChannelPoster poster={poster} channelName={channelName} topic={posterTopic} serverName={serverName} />
    : null;

  return (
    <MentionViewerContext.Provider value={mentionViewer}>
      {/*
        The three panels carried no landmark roles, so the only roles in the
        whole document were status, textbox and tooltip — a screen-reader user
        had no way to move between channels, conversation and members. Radix's
        Box and Flex only render as div or span, so the roles go on the existing
        containers rather than restructuring into main/nav/aside.
      */}
      <div className="grow overflow-hidden" role="main" aria-label="Conversation" data-gryt="chat-view" style={{ minWidth: 0,
          background: "var(--gryt-neutral-3)",
          borderRadius: flush ? 0 : "var(--gryt-radius-xl)",
          position: "relative",
        }} onDragEnter={handleViewDragEnter} onDragLeave={handleViewDragLeave} onDragOver={handleViewDragOver} onDropCapture={clearDragOver} onDrop={handleViewDrop}>
        {isDragOver && (
          <div className="chat-view-drop-overlay">
            <div className="chat-view-drop-overlay-content">
              <PiCloudArrowUpFill size={48} />
              <span>Drop files here</span>
            </div>
          </div>
        )}
        {/* The conversation and the thread share this row. Beside it the panel is
            a column of its own; below the breakpoint it covers the row instead. */}
        <div className="flex h-full w-full" style={{ position: "relative" }}>
        <div className="flex min-w-0 grow flex-col p-3" style={{ position: "relative", timelineScope: "--chat-poster" } as React.CSSProperties}>
          {channelName && (
            <div className="flex min-w-0 items-center gap-2" data-gryt="chat-header" style={strip ? { ...stripLayers(stripVars), ...STRIP_STYLE } : { marginBottom: "16px", paddingBottom: "12px", borderBottom: "1px solid var(--gryt-neutral-6)" }}>
              {strip && (
                <div aria-hidden className="chat-strip-bg absolute inset-0 overflow-hidden" style={{ borderRadius: "inherit", background: "var(--poster-bg, var(--gryt-accent-9))" }}>
                  <div className="chat-strip-pat absolute inset-x-0 top-0 -bottom-6" style={{ backgroundImage: "var(--pat-img, none)", backgroundSize: "cover" }} />
                </div>
              )}
              <div className={strip ? "chat-strip-pill flex min-w-0 items-center gap-2" : "flex min-w-0 items-center gap-2"} style={strip ? PILL_STYLE : { display: "contents" }}>
              {headerLead}
              {headerIcon ?? <HeaderGlyph forum={isForum} automated={automated} voice={channelType === "voice" && conversationKind === "channel"} color={conversationKind === "channel" ? channelColor : null} />}
              {/* One line that gives way, or a long name pushes the buttons out of a narrow window. */}
              {headerSubtitle ? (
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="min-w-0 truncate font-bold" title={channelName} style={{ fontSize: 17, color: "var(--gryt-neutral-12)" }}>
                    <EmojiText text={channelName} />
                  </span>
                  {headerSubtitle}
                </span>
              ) : (
                <span className="min-w-0 truncate text-lg font-bold" title={channelName} style={{ color: "var(--gryt-neutral-12)" }}>
                  <EmojiText text={channelName} />
                </span>
              )}
              {headerDetail}
              </div>
              <div className={strip ? "chat-strip-pill flex shrink-0 items-center gap-1" : "flex shrink-0 items-center gap-1"} style={strip ? { ...PILL_STYLE, marginLeft: "auto" } : { marginLeft: "auto" }}>
                {onSearch && (
                  <Tooltip title={`Search (${SEARCH_SHORTCUT})`}>
                    <button type="button" aria-label="Search" data-gryt="search-button" onClick={onSearch} className="flex cursor-pointer items-center rounded border-0 bg-transparent p-1 max-[360px]:hidden" style={{ color: "var(--gryt-neutral-11)" }}>
                      <PiMagnifyingGlassBold size={16} />
                    </button>
                  </Tooltip>
                )}
                {!isForum && !hidePins && (
                  <PinsButton pins={pins} memberList={memberList} onJump={jumpToMessage} />
                )}
                {moreMenu && (
                  <Menu.Root>
                    <Tooltip title="More">
                      <Menu.Trigger
                        aria-label="More"
                        data-gryt="chat-more"
                        render={<button type="button" className="flex cursor-pointer items-center rounded border-0 bg-transparent p-1" style={{ color: "var(--gryt-neutral-11)" }} />}
                      >
                        <PiDotsThreeBold size={16} />
                      </Menu.Trigger>
                    </Tooltip>
                    <Menu.Portal>
                      <Menu.Positioner align="end">
                        <Menu.Popup className="min-w-60">{moreMenu}</Menu.Popup>
                      </Menu.Positioner>
                    </Menu.Portal>
                  </Menu.Root>
                )}
                {headerAction}
              </div>
            </div>
          )}

          {underHeader}

          {isForum ? (
            <ForumView
              socketConnection={socketConnection ?? null}
              conversationId={conversationKey ?? ""}
              serverHost={serverHost}
              currentUserId={currentUserId}
              forumTags={forumTags ?? []}
              onOpenTopic={threads.openSummary}
              readOnlyLine={mayPost ? undefined : READ_ONLY_LINE}
            />
          ) : (
          <>
          {/* Above the messages rather than under the header, so it is the
              first thing read on the way down to the composer, and so it
              scrolls with a long conversation instead of sitting over it. */}
          {/* Not when it's unencrypted: the header, the box and the dots say that now (board 5). */}
          {conversationKind === "dm" && sealing?.kind !== "plaintext" && <DirectMessagePrivacyNotice decision={sealing} peerInClear={peerInClear} />}

          {/* One notice. There were two blocks on this same condition, so both drew, and the
              editor placeholder said it a third time. */}
          {showVoiceDisabled && (
            <div className="flex grow items-center justify-center">
              <span className="text-sm text-gryt-muted" style={{ textAlign: "center", padding: "16px", maxWidth: "300px" }}>
                There&rsquo;s no text chat here right now. It&rsquo;s either switched off for this
                channel, or you need to join the call first.
              </span>
            </div>
          )}
          {!showVoiceDisabled && isLoadingMessages && (
            <div className="flex grow flex-col justify-end" style={{ paddingBottom: "16px" }}>
              <MessageSkeleton />
            </div>
          )}
          {!showVoiceDisabled && !isLoadingMessages && chatMessages.length === 0 && (
            <div className="flex grow flex-col items-center justify-center gap-4" style={{ paddingBottom: "16px" }}>
              {cloudWelcomeHost ? (
                <CloudWelcome host={cloudWelcomeHost} serverName={serverName ?? cloudWelcomeHost} />
              ) : (
                <>
                  {posterHere ? (
                    <div className="w-full self-stretch">{posterHere}</div>
                  ) : (
                    <WelcomeMessage channelName={channelName} channelType={channelType} conversationKind={conversationKind} serverName={serverName} automated={automated} sealing={sealing} />
                  )}
                  {discordOfferHost && <DiscordOffer host={discordOfferHost} />}
                </>
              )}
            </div>
          )}
          {!showVoiceDisabled && !isLoadingMessages && chatMessages.length > 0 && showMessages && (
            <div
              ref={scrollRef}
              className="chat-scroll-container"
              onScroll={handleScroll}
            >
              {isLoadingOlder && (
                <div className="flex justify-center py-2">
                  <span className="text-xs text-gryt-muted">Loading older messages...</span>
                </div>
              )}
              {!isLoadingOlder && !hasOlderMessages && posterHere}
                {chatMessages.map((m, i) => {
                  const meta = messageMetadata[i];
                  if (!meta) return null;

                  const replyOriginal = m.reply_to_message_id
                    ? messageMap.get(m.reply_to_message_id) ?? m.reply_original
                    : undefined;
                  const replyPreviewText = m.reply_to_message_id ? getReplyPreview(replyOriginal ?? null, 100, mentionViewer.channelName) : null;
                  const isMentioned = mentionsViewer(m, currentUserId, massViewer);

                  /* Your own send is drawn at once and swapped for the server's copy, with a new id
                     but the same nonce. Keyed by that, the row stays put rather than remounting. */
                  const rowKey = m.nonce ?? m.message_id;
                  // Marked for the length of the fade, not one render: a send re-renders when the server confirms it.
                  if (!seenMessageIdsRef.current.has(rowKey) && i >= chatMessages.length - 10) enteringRef.current.set(rowKey, Date.now());
                  seenMessageIdsRef.current.add(rowKey);
                  const enteredAt = enteringRef.current.get(rowKey);
                  const isNew = enteredAt !== undefined && Date.now() - enteredAt < MESSAGE_ENTER_MS;
                  if (enteredAt !== undefined && !isNew) enteringRef.current.delete(rowKey);

                  // The first message after it switched to encrypted on its own gets the line above it.
                  const prev = chatMessages[i - 1];
                  const encryptedHere = sealedFrom !== null && !!prev && !prev.sealed && !prev.mls
                    && new Date(prev.created_at).getTime() < sealedFrom && new Date(m.created_at).getTime() >= sealedFrom;
                  const discordEnds = !!prev?.imported_from && !m.imported_from;

                  return (
                    <Fragment key={rowKey}>
                    {encryptedHere && (
                      <div role="note" className="flex items-center gap-3 py-2 text-xs" style={{ color: "var(--gryt-neutral-10)" }}>
                        <span className="h-px flex-1" style={{ background: "var(--gryt-neutral-5)" }} />
                        <span className="gryt-on-pattern flex items-center gap-1.5"><PiShieldCheckFill size={11} aria-hidden /> Encrypted from here on</span>
                        <span className="h-px flex-1" style={{ background: "var(--gryt-neutral-5)" }} />
                      </div>
                    )}
                    {discordEnds && (
                      <div role="note" className="flex items-center gap-3 py-2 text-xs" style={{ color: "var(--gryt-neutral-10)" }}>
                        <span className="h-px flex-1" style={{ background: "var(--gryt-neutral-5)" }} />
                        <span className="flex items-center gap-1.5"><PiArchiveFill size={11} aria-hidden /> Discord history ends here</span>
                        <span className="h-px flex-1" style={{ background: "var(--gryt-neutral-5)" }} />
                      </div>
                    )}
                    <MessageRow
                      message={m}
                      meta={meta}
                      replyPreviewText={replyPreviewText}
                      isMentioned={isMentioned}
                      isNew={isNew}
                      customEmojiList={customEmojiList}
                      memberNicknames={memberNicknames}
                      blurProfanity={blurProfanity}
                      smileyConversion={smileyConversion}
                      disabledSmileys={disabledSmileys}
                      serverHost={serverHost}
                      currentUserId={currentUserId}
                      currentUserNickname={currentUserNickname}
                      canDeleteAny={!!canDeleteAny}
                      chatMediaVolume={chatMediaVolume}
                      memberList={memberList}
                      setChatMediaVolume={setChatMediaVolume}
                      onReaction={handleReaction}
                      onReply={handleReply}
                      onEdit={startEditing}
                      onReport={handleReport}
                      onDelete={requestDelete}
                      scrollToMessage={jumpToMessage}
                      onLightboxOpen={onLightboxOpen}
                      threadSummary={threads.summaries[m.message_id]}
                      threadUnread={threadCountsFor(threads.summaries[m.message_id]?.thread_id).unread}
                      threadMentions={threadCountsFor(threads.summaries[m.message_id]?.thread_id).mentions}
                      onStartThread={conversationKind === "dm" || !mayPost ? undefined : threads.startThread}
                      onOpenThread={threads.openThread}
                      /* Channels are never sealed, so the mark would be on every
                         message and mean nothing. */
                      unencrypted={conversationKind === "dm" && !m.sealed && !m.mls && !marksHidden && m.sender_server_id !== "system"}
                      conversationEncrypted={sealing?.kind === "seal"}
                      conversationTitle={channelName}
                      mlsReports={!!mls?.reportsTaken}
                      pinned={pins.isPinned(m)}
                      onTogglePin={mayPin ? pins.setPinned : undefined}
                    />
                    </Fragment>
                  );
                })}
              {historyWindow?.loadingNewer && (
                <div className="flex justify-center py-2">
                  <span className="text-xs text-gryt-muted">Loading newer messages...</span>
                </div>
              )}
            </div>
          )}

          {(historyWindow?.hasNewer || farFromBottom || newBelow > 0) && (
            // Zero-height anchor, so the pill floats over the last messages instead of pushing them up.
            <div className="relative h-0">
              <button
                type="button"
                data-gryt="history-window-bar"
                onClick={returnToPresent}
                className="absolute bottom-full left-1/2 z-10 mb-2 flex -translate-x-1/2 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs shadow-lg transition-colors hover:brightness-110"
                style={{ background: "var(--gryt-neutral-3)", borderColor: "var(--gryt-neutral-6)", color: "var(--gryt-neutral-12)" }}
              >
                {newBelow > 0 && (
                  <>
                    <span style={{ color: "var(--gryt-accent-11)", fontWeight: 600 }}>{newBelow > 99 ? "99+" : newBelow} new</span>
                    <span aria-hidden="true" style={{ color: "var(--gryt-neutral-9)" }}>·</span>
                  </>
                )}
                Jump to present
                <PiArrowDownBold aria-hidden="true" size={12} />
              </button>
            </div>
          )}

          {/* Above the composer rather than a toast: it has to still be on screen
              when somebody comes back to a box that stopped taking input. */}
          {mls?.archiveFailed && <LocalHistoryProblem compact />}

          {mls?.notice && !mls.archiveFailed && <MlsNoticeLine notice={mls.notice} actions={mls.actions ?? []} />}

          {muteLine && (
            <div
              aria-live="polite"
              className="mb-1.5 flex items-start gap-1.5 px-1 text-xs leading-snug"
              style={{ color: "var(--gryt-neutral-11)" }}
            >
              <PiProhibitFill aria-hidden="true" size={13} style={{ flexShrink: 0, marginTop: "1px" }} />
              <span>{muteLine}</span>
            </div>
          )}

          {automated ? (
            <div
              className="mt-1 flex items-center gap-3 px-4 py-3 text-sm"
              style={{ borderRadius: "var(--gryt-radius-md)", border: "1px dashed var(--gryt-neutral-6)", background: "var(--gryt-neutral-3)", color: "var(--gryt-neutral-11)" }}
            >
              <PiRobotFill size={22} style={{ color: "var(--gryt-neutral-9)", flexShrink: 0 }} />
              <span>This is an automated channel &mdash; messages come from bots and the system. You can read here, but not post.</span>
            </div>
          ) : (
          <>
          {serverHost && <StorageFull host={serverHost} serverName={serverName ?? serverHost} isOwner={isOwner === true} />}
          <TypingIndicator typingUsers={typingUsers} serverHost={serverHost} nameTags={nameTagsFor(memberList)} />
          <ChatEditorBar
            replyingTo={replyingTo}
            editingMessage={editingMessage}
            editorRef={editorRef}
            placeholder={editorPlaceholder}
            unencrypted={inClear && !offlineLine}
            disabled={editorDisabled}
            allowFiles={mayHere("attach_files")}
            maxFileSize={maxFileSize}
            memberList={composerMentions}
            channelList={composerChannels}
            getSenderName={getSenderName}
            onCancelReply={cancelReply}
            onCancelEditing={cancelEditing}
            onSend={handleEditorSend}
            onCreatePoll={offersPolls ? () => setPollOpen(true) : undefined}
            onArrowUpEmpty={handleArrowUpEmpty}
            onTyping={emitTyping}
            onStopTyping={emitStopTyping}
            onChange={noteDraft}
            serverHost={serverHost}
            confirmMassMention={confirmMassMention}
          />
          </>
          )}
          </>
          )}
          </div>
          {threads.open && (
            <ThreadPanel
              beside={threadBeside && !threadExpanded}
              expanded={threadBeside && threadExpanded}
              onToggleExpand={threadBeside ? () => setThreadExpanded(!threadExpanded) : undefined}
              channelName={channelName}
              thread={threads.open.thread}
              root={threads.open.root}
              messages={visibleThreadMessages}
              loading={threads.open.loading}
              renderMessage={renderThreadMessage}
              renderComposer={renderThreadComposer}
              hasOlder={threads.open.hasOlder}
              loadingOlder={threads.open.loadingOlder}
              onLoadOlder={threads.loadOlder}
              error={threads.open.error}
              onRetry={threads.retryFetch}
              onClose={closeThread}
              onSetStatus={maySetThreadStatus ? threads.setStatus : undefined}
              typingIndicator={
                <TypingIndicator typingUsers={threadTypingUsers} serverHost={serverHost} nameTags={nameTagsFor(memberList)} />
              }
              forumTags={forumTags ?? []}
              onSetTags={maySetThreadStatus ? threads.setTags : undefined}
            />
          )}
        </div>
      </div>
      {offersPolls && <PollDialog open={pollOpen} onOpenChange={setPollOpen} serverHost={serverHost} onPost={postPoll} />}
      {lightboxImage && (
        <ImageLightbox
          src={lightboxImage.src}
          alt={lightboxImage.alt}
          gallery={lightboxImage.gallery}
          onClose={() => setLightboxImage(null)}
        />
      )}
      <ConfirmDialog
        open={!!pendingDeleteMessage}
        onOpenChange={(open) => { if (!open) setPendingDeleteMessage(null); }}
        title="Delete message?"
        description={deleteDescription}
        confirmLabel="Delete"
        onConfirm={confirmDelete}
      />
      <ConfirmDialog
        open={!!massSend}
        onOpenChange={(open) => { if (!open) setMassSend(null); }}
        title={`Notify up to ${massSend?.here ? massReach.online : massReach.all} people?`}
        description={massSend?.here
          ? "@here pings everyone who's online and can read this channel. Each of them gets a notification."
          : `@everyone pings everyone who can read this channel, and ${massReach.online} of them are online right now. Each of them gets a notification.`}
        confirmLabel="Send and notify"
        confirmTone="primary"
        onConfirm={() => { massSend?.send(); setMassSend(null); }}
      />
    </MentionViewerContext.Provider>
  );
});

ChatView.displayName = "ChatView";
