import { SFUConnectionState, useSFU } from "@gryt/voice";
import { useEffect, useRef } from "react";

import { useSockets } from "@/socket";

import { peerMoves, peersInChannel } from "./peersInChannel";
import { useVoiceSounds } from "./useVoiceSounds";

/** A dropped signalling socket reconnects within seconds; leaving and coming back in that time plays nothing. */
export const LEAVE_GRACE_MS = 5_000;

/** The "someone joined" and "someone left" sounds, for the channel you're connected to. */
export function usePeerVoiceSounds() {
  const { connectionState, currentServerConnected: host, currentChannelConnected: channel } = useSFU();
  const { clients, sockets } = useSockets();
  const { playPeerJoin, playPeerLeave } = useVoiceSounds();
  const last = useRef<{ call: string; peers: Set<string> } | null>(null);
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
    last.current = { call, peers };
    // The people already there when you join are the baseline, not arrivals.
    if (!before || before.call !== call) {
      pending.current.forEach(clearTimeout);
      pending.current.clear();
      return;
    }
    const { joined, back, left } = peerMoves(before.peers, peers, new Set(pending.current.keys()));
    for (const p of back) {
      clearTimeout(pending.current.get(p));
      pending.current.delete(p);
    }
    for (const p of left) {
      pending.current.set(p, setTimeout(() => {
        pending.current.delete(p);
        playLeave.current();
      }, LEAVE_GRACE_MS));
    }
    if (joined.length) playPeerJoin();
    // Sound settings changing must not replay a join or leave.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connectionState, host, channel, hostClients, selfId]);

  useEffect(() => () => pending.current.forEach(clearTimeout), []);
}
