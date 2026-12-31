// WebRTC's own numbers about a connection, easier to ask.
export async function readStats(pc) {
  const all = [...(await pc.getStats()).values()];
  const byId = (id) => all.find((s) => s.id === id);
  const find = (type, kind) => all.find((s) => s.type === type && (!kind || s.kind === kind));
  const route = byId(find('transport')?.selectedCandidatePairId);
  return {
    find, byId,
    codec: (stream) => byId(stream?.codecId)?.mimeType?.split('/')[1],
    // The way the packets take: how long a round trip is, and through which doors.
    route: route && {
      ping: (route.currentRoundTripTime ?? 0) * 1000, room: route.availableOutgoingBitrate,
      mine: byId(route.localCandidateId), theirs: byId(route.remoteCandidateId),
    },
  };
}
