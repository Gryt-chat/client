import { SFUConnectionState, useSFU } from "@gryt/voice";
import { useEffect, useRef } from "react";

import { useSockets } from "@/socket";

import { leaveReason, peerMoves, peersInChannel } from "./peersInChannel";
import { useVoiceSounds } from "./useVoiceSounds";

/** A dropped signalling socket reconnects within seconds; leaving and coming back in that time plays nothing. */
export const LEAVE_GRACE_MS = 5_000;

/** The "someone joined" and "someone left" sounds, for the channel you're connected to. */
export function usePeerVoiceSounds() {
  const { connectionState, currentServerConnected: host, currentChannelConnected: channel } = useSFU();
  const { clients, sockets } = useSockets();
  const { playPeerJoin, playPeerLeave } = useVoiceSounds();
  const last = useRef<{ call: string; peers: Set<string>; names: Map<string, string> } | null>(null);
  const pending = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const playLeave = useRef(playPeerLeave);
  playLeave.current = playPeerLeave;

  const hostClients = host ? clients[host] : undefined;
  const selfId = host ? sockets[host]?.id : undefined;
  useEffect(() => {
    if (connectionState !== SFUConnectionState.CONNECTED || !host || !channel) {
      last.current = null;
      pending.current.forEach(clearTimeout);
      pending.current.clear();
      return;
    }
    const call = `${host}/${channel}`;
    const peers = peersInChannel(hostClients ?? {}, channel, selfId);
    const before = last.current;
    const names = new Map<string, string>();
    for (const [id, c] of Object.entries(hostClients ?? {})) names.set(c.serverUserId ?? id, c.nickname ?? id);
    last.current = { call, peers, names };
    // The people already there when you join are the baseline, not arrivals.
    if (!before || before.call !== call) {
      pending.current.forEach(clearTimeout);
      pending.current.clear();
      return;
    }
    const { joined, back, left } = peerMoves(before.peers, peers, new Set(pending.current.keys()));
    const name = (p: string) => names.get(p) ?? before.names.get(p) ?? p;
    for (const p of back) {
      console.log(`[VoiceSounds] ${name(p)} came back within ${LEAVE_GRACE_MS / 1000}s, no sound`);
      clearTimeout(pending.current.get(p));
      pending.current.delete(p);
    }
    for (const p of left) {
      console.log(`[VoiceSounds] ${name(p)} left: ${leaveReason(hostClients ?? {}, p, channel)}`);
      pending.current.set(p, setTimeout(() => {
        pending.current.delete(p);
        console.log(`[VoiceSounds] leave sound: ${name(p)}`);
        playLeave.current();
      }, LEAVE_GRACE_MS));
    }
    if (joined.length) {
      console.log(`[VoiceSounds] join sound: ${joined.map(name).join(", ")}`);
      playPeerJoin();
    }
    // Sound settings changing must not replay a join or leave.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connectionState, host, channel, hostClients, selfId]);

  useEffect(() => () => pending.current.forEach(clearTimeout), []);
}
