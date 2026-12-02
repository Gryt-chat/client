import "../style.css";
import "./electronStub";

import { type CardStyle, createGrytTheme, grytTheme, grytThemeToOptions, MemberCardEditor, randomCardStyle, seedFromId } from "@gryt/ui";
import { avatarSeed, owlAvatarColour } from "@gryt/owl";
import { type ChangeEvent, useEffect, useState } from "react";
import ReactDOM from "react-dom/client";

import type { MemberInfo } from "../packages/socket/src/components/MemberSidebar";
import { Card } from "./people";

/** A card as the teaser keeps it: the client's member fields, with its pictures saved next to cards.json. */
export type SavedCard = {
  slug: string; nickname: string; status: string; statusLine: string; bio: string; pronouns: string;
  cardStyle: CardStyle; avatarFileId?: string; bannerFileId?: string; avatarVideo?: boolean; bannerVideo?: boolean;
};

const vars = createGrytTheme(grytThemeToOptions(grytTheme, "dark")) as Record<string, string>;
for (const [k, v] of Object.entries(vars)) document.documentElement.style.setProperty(k, v);
document.documentElement.classList.add("dark");

/** Who a new card belongs to: a name, a presence and lines to go with it, so only the look is left to make. */
const PEOPLE: [string, string, string, string, string][] = [
  ["Juniper", "online", "Around tonight for co-op", "Mostly on after nine.", "she/her"],
  ["Kestrel", "afk", "Back in ten", "Mains support. Never the healer.", ""],
  ["Saffron", "in_voice", "Recording, ping if it's on fire", "Makes the server's emoji.", "they/them"],
  ["Moss", "online", "Lobby's open", "Here for the voice channels.", "he/him"],
  ["Wren", "online", "Learning Rust, send help", "Builds bots nobody asked for.", "she/her"],
  ["Pepper", "in_voice", "Movie night host", "Picks the films. Takes no notes.", ""],
  ["Basil", "offline", "Gone fishing", "Back on Monday.", "he/him"],
  ["Nova", "online", "Ranked after dinner", "Diamond, somehow.", "she/her"],
  ["Rook", "afk", "Making tea", "Has opinions about keyboards.", "he/him"],
  ["Hazel", "online", "Streaming in 5", "Plays everything badly, on purpose.", "she/her"],
  ["Comet", "in_voice", "Duo queue anyone?", "Up late fixing the server again.", "they/them"],
  ["Maple", "online", "New avatar who dis", "Draws the owls.", "she/her"],
  ["Echo", "online", "Back from the gym", "Only plays support.", "he/him"],
  ["Biscuit", "afk", "Feeding the cat", "The cat is the real admin.", "she/her"],
  ["Marlow", "in_voice", "Listening in", "Mostly lurks, sometimes talks.", "he/him"],
  ["Quill", "online", "Writing the patch notes", "Keeps the changelog honest.", "they/them"],
  ["Rune", "online", "Raid at 8", "Tank main since forever.", "he/him"],
  ["Clover", "online", "Lucky streak", "Wins every giveaway somehow.", "she/her"],
  ["Atlas", "offline", "Travelling", "Plays from wherever the Wi-Fi works.", "he/him"],
  ["Indigo", "online", "Making a playlist", "Runs the music bot.", "they/them"],
  ["Fennel", "in_voice", "Cooking stream", "Feeds everyone in the call.", "he/him"],
  ["Orbit", "online", "Speedrunning", "Has a timer running right now.", "they/them"],
  ["Thistle", "afk", "Brb", "Means it, comes back in a minute.", "she/her"],
  ["Pixel", "online", "Pixel art night", "Makes the server icons.", "she/her"],
  ["Drift", "online", "Late shift done", "Night owl, literally.", "he/him"],
  ["Willow", "in_voice", "Study session", "Lo-fi and flashcards.", "she/her"],
  ["Cobalt", "online", "Building a PC", "Will tell you about the cable management.", "he/him"],
  ["Fable", "online", "Reading the lore", "Knows every quest by heart.", "they/them"],
  ["Sprout", "online", "First day here", "Say hi!", "she/her"],
  ["Glacier", "offline", "Snowed in", "Slow replies, warm heart.", "he/him"],
  ["Mango", "online", "Snack break", "Brings the memes.", "she/her"],
  ["Tansy", "in_voice", "Board game night", "Always the banker.", "she/her"],
  ["Vesper", "online", "Up past midnight", "Plays horror games with the lights off.", "they/them"],
  ["Lumen", "online", "Tweaking the lights", "RGB everything.", "he/him"],
];
const slugOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "card";
type Media = { url: string; video: boolean; fileId: string };

function Maker() {
  const [cards, setCards] = useState<SavedCard[]>([]);
  const [name, setName] = useState(PEOPLE[0][0]);
  const [statusLine, setStatusLine] = useState(PEOPLE[0][2]);
  const [bio, setBio] = useState(PEOPLE[0][3]);
  const [pronouns, setPronouns] = useState(PEOPLE[0][4]);
  const [status, setStatus] = useState(PEOPLE[0][1]);
  // The card being changed; null means Save adds a new one.
  const [editing, setEditing] = useState<string | null>(null);
  const [style, setStyle] = useState<CardStyle>(() => randomCardStyle());
  const [avatar, setAvatar] = useState<Media | null>(null);
  const [banner, setBanner] = useState<Media | null>(null);
  const [note, setNote] = useState("");
  const [avatarPath, setAvatarPath] = useState("");
  const [bannerPath, setBannerPath] = useState("");
  const [wholeAll, setWholeAll] = useState(false);

  const load = () => fetch("/__cards").then((r) => r.json()).then(setCards);
  useEffect(() => { void fetch("/__cards").then((r) => r.json()).then((list: SavedCard[]) => { setCards(list); fresh(list); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // A picked file goes to the teaser's folder at once, so the card shows it the way the film will.
  const upload = async (body: object) => {
    const r = await fetch("/__cards/file", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok) { setNote(`Couldn't use that file: ${await r.text()}`); return null; }
    const { fileId } = (await r.json()) as { fileId: string };
    return { url: `/api/uploads/files/${fileId}`, video: /\.(mp4|webm)$/.test(fileId), fileId } as Media;
  };
  const pick = (set: (m: Media | null) => void) => (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const r = new FileReader();
    r.onload = async () => set(await upload({ name: file.name, data: String(r.result) }));
    r.readAsDataURL(file);
  };
  const fromPath = async (path: string, set: (m: Media | null) => void) => { if (path.trim()) set(await upload({ path: path.trim() })); };

  const fresh = (taken: SavedCard[]) => {
    const used = new Set(taken.map((c) => c.nickname));
    const [n, st, line, b, pr] = PEOPLE.find((p) => !used.has(p[0])) ?? [`Owl ${taken.length + 1}`, "online", "Around", "", ""];
    setEditing(null); setName(n); setStatus(st); setStatusLine(line); setBio(b); setPronouns(pr); setStyle(randomCardStyle()); setAvatar(null); setBanner(null);
  };


  const save = async (asNew: boolean) => {
    // A new card never takes another's slug, even with the same name.
    const taken = new Set(cards.map((c) => c.slug));
    let slug = !asNew && editing ? editing : slugOf(name);
    for (let n = 2; (asNew || !editing) && taken.has(slug); n++) slug = `${slugOf(name)}-${n}`;
    const body = JSON.stringify({
      update: !asNew && !!editing,
      card: { slug, nickname: name, status, statusLine, bio, pronouns, cardStyle: style, avatarFileId: avatar?.fileId, bannerFileId: banner?.fileId, avatarVideo: avatar?.video, bannerVideo: banner?.video },
    });
    const r = await fetch("/__cards", { method: "POST", headers: { "Content-Type": "application/json" }, body });
    if (!r.ok) { setNote(`Couldn't save: ${await r.text()}`); return; }
    const list = (await (await fetch("/__cards")).json()) as SavedCard[];
    setCards(list);
    if (asNew || !editing) {
      // Keep the look and pictures to change for the next card; only the person moves on.
      const usedNames = new Set(list.map((c) => c.nickname));
      const next = PEOPLE.find((p) => !usedNames.has(p[0]));
      setEditing(null);
      if (next) { setName(next[0]); setStatus(next[1]); setStatusLine(next[2]); setBio(next[3]); setPronouns(next[4]); }
      setNote(`Saved ${name} as card ${list.length}. Change anything and save again for the next one.`);
    } else { setEditing(null); setNote(`Updated ${name}. The next Save makes a new card.`); }
  };

  const mediaOf = (fileId?: string, video?: boolean) => (fileId ? { url: `/api/uploads/files/${fileId}`, video: !!video, fileId } as Media : null);
  const edit = (c: SavedCard) => {
    setEditing(c.slug); setName(c.nickname); setStatus(c.status); setStatusLine(c.statusLine); setBio(c.bio); setPronouns(c.pronouns); setStyle(c.cardStyle);
    setAvatar(mediaOf(c.avatarFileId, c.avatarVideo)); setBanner(mediaOf(c.bannerFileId, c.bannerVideo));
    setNote(`Editing ${c.nickname}. Save updates this card.`); scrollTo({ top: 0, behavior: "smooth" });
  };

  const remove = async (slug: string) => { await fetch(`/__cards/${slug}`, { method: "DELETE" }); if (editing === slug) setEditing(null); await load(); };

  const preview: MemberInfo = {
    serverUserId: `u-card-${slugOf(name)}`, nickname: name || "Gryt", status, statusLine, bio, pronouns: pronouns || null,
    isMuted: false, isDeafened: false, color: "#968ff8", isConnectedToVoice: false, hasJoinedChannel: false, streamID: "", role: "member",
    cardStyle: style, avatarFileId: avatar?.fileId, bannerFileId: banner?.fileId, avatarVideo: avatar?.video, bannerVideo: banner?.video,
  } as MemberInfo;

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 24, padding: 24, minHeight: "100vh", boxSizing: "border-box", background: "var(--gryt-bg)", color: "var(--gryt-neutral-12)" }}>
      <aside style={{ width: 380, height: "calc(100vh - 48px)", borderRadius: 16, overflow: "hidden", boxShadow: "0 0 0 1px var(--gryt-neutral-6)" }}>
        <MemberCardEditor appearance="dark" bannerUrl={banner?.url ?? null} nickname={name} onChange={setStyle} owlHex={owlAvatarColour(avatarSeed(name) ?? name)} seed={seedFromId(name)} value={style} />
      </aside>
      <section style={{ display: "flex", flexDirection: "column", gap: 14, width: 360 }}>
        <h1 style={{ margin: 0, fontSize: 22 }}>Teaser cards</h1>
        <p style={{ margin: 0, fontSize: 13, color: "var(--gryt-neutral-11)" }}>Every card saved here gets the same shot in the teaser, flicked through on the beat. Pictures, GIFs and short MP4s all work.</p>
        {[["Name", name, setName], ["Status line", statusLine, setStatusLine], ["Bio", bio, setBio], ["Pronouns", pronouns, setPronouns]].map(([label, value, set]) => (
          <label key={label as string} style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, fontWeight: 700, color: "var(--gryt-neutral-11)" }}>
            {label as string}
            <input value={value as string} onChange={(e) => (set as (v: string) => void)(e.target.value)} style={{ font: "14px inherit", padding: "8px 10px", borderRadius: 10, border: "1px solid var(--gryt-neutral-6)", background: "var(--gryt-neutral-2)", color: "inherit" }} />
          </label>
        ))}
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, fontWeight: 700, color: "var(--gryt-neutral-11)" }}>
          Presence
          <select value={status} onChange={(e) => setStatus(e.target.value)} style={{ padding: 8, borderRadius: 10, background: "var(--gryt-neutral-2)", color: "inherit", border: "1px solid var(--gryt-neutral-6)" }}>
            {["online", "in_voice", "afk", "offline"].map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <label className="gryt-button" style={BTN}>{avatar ? "Change avatar" : "Avatar"}<input type="file" accept="image/*,video/mp4,video/webm" hidden onChange={pick(setAvatar)} /></label>
          <label className="gryt-button" style={BTN}>{banner ? "Change banner" : "Banner"}<input type="file" accept="image/*,video/mp4,video/webm" hidden onChange={pick(setBanner)} /></label>
          <button type="button" style={{ ...BTN, background: "var(--gryt-accent-9)", color: "var(--gryt-accent-contrast, #14121f)" }} onClick={() => save(!editing)}>{editing ? "Save changes" : "Save"}</button>
        </div>
        {[["Or an avatar path on this Mac", avatarPath, setAvatarPath], ["Or a banner path", bannerPath, setBannerPath]].map(([label, value, set]) => (
          <label key={label as string} style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12, fontWeight: 700, color: "var(--gryt-neutral-11)" }}>
            {label as string}
            <input value={value as string} placeholder="/Users/you/Downloads/avatar.gif" onChange={(e) => (set as (v: string) => void)(e.target.value)} onBlur={(e) => fromPath(e.target.value, (label as string).includes("avatar") ? setAvatar : setBanner)} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} style={{ font: "13px inherit", padding: "8px 10px", borderRadius: 10, border: "1px solid var(--gryt-neutral-6)", background: "var(--gryt-neutral-2)", color: "inherit" }} />
          </label>
        ))}
        {note && <p style={{ margin: 0, fontSize: 13 }}>{note}</p>}
      </section>
      <section style={{ width: 340 }}>
        <Card key={`${avatar?.fileId}-${banner?.fileId}`} member={preview} />
      </section>
      <section style={{ width: "100%", display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <h2 style={{ margin: 0, fontSize: 16 }}>Saved ({cards.length}). Click one to edit it.</h2>
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}><input type="checkbox" checked={wholeAll} onChange={(e) => setWholeAll(e.target.checked)} />Show all as Whole card</label>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: 20, alignItems: "start" }}>
          {cards.map((c) => (
            <div key={c.slug} onClick={() => edit(c)} style={{ display: "flex", flexDirection: "column", gap: 6, cursor: "pointer", borderRadius: 18, outline: editing === c.slug ? "2px solid var(--gryt-accent-9)" : "none", outlineOffset: 4 }}>
              <Card member={memberOf(c, wholeAll)} />
              <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "var(--gryt-neutral-11)" }}>
                <span style={{ flex: 1 }}>{c.slug}</span>
                <button type="button" style={BTN} onClick={(e) => { e.stopPropagation(); void remove(c.slug); }}>Remove</button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

const memberOf = (c: SavedCard, whole: boolean) => ({
  serverUserId: `u-card-${c.slug}`, nickname: c.nickname, status: c.status, statusLine: c.statusLine, bio: c.bio, pronouns: c.pronouns || null,
  isMuted: false, isDeafened: false, color: "#968ff8", isConnectedToVoice: false, hasJoinedChannel: false, streamID: "", role: "member",
  cardStyle: whole ? { ...c.cardStyle, bannerSize: "card" } : c.cardStyle, avatarFileId: c.avatarFileId, bannerFileId: c.bannerFileId, avatarVideo: c.avatarVideo, bannerVideo: c.bannerVideo,
}) as MemberInfo;

const BTN = { font: "600 13px inherit", padding: "8px 12px", borderRadius: 10, border: "1px solid var(--gryt-neutral-6)", background: "var(--gryt-neutral-3)", color: "var(--gryt-neutral-12)", cursor: "pointer" } as const;

ReactDOM.createRoot(document.getElementById("root")!).render(<Maker />);
