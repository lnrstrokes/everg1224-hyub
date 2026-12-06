/**
 * Dataset Reconciliation — Phase 1: Data Integrity & Report Lineage
 *
 * Compares two report datasets (by video ID and channel ID) and identifies:
 * - Videos present in both reports.
 * - Videos unique to either report.
 * - Duplicate video IDs.
 * - Channels appearing in multiple classifications.
 * - Missing or unmatched records.
 * - Differences in snapshot timestamps and view counts.
 *
 * IMPORTANT: Never silently force totals to reconcile. Display discrepancies
 * and explain their possible causes.
 */

export interface ReconciliationVideo {
  videoId: string;
  channelId?: string;
  channelName?: string;
  viewCount?: number | null;
}

export interface ReconciliationChannel {
  channelId: string;
  channelName?: string;
  classifications?: string[];
}

export interface ReportSnapshot {
  reportId: string;
  reportType?: string;
  reportCategory?: string;
  generationTimestampUtc?: string;
  sourceSnapshotTimestamp?: string;
  searchCategory?: string;
  uniqueChannels?: number;
  uniqueVideos?: number;
  totalSnapshotViews?: number;
  classificationMethodologyVersion?: string;
  /** Video IDs in this report's dataset. */
  videoIds: string[];
  /** Videos with metadata for comparison. */
  videos?: ReconciliationVideo[];
  /** Channel IDs in this report's dataset. */
  channelIds: string[];
  /** Channels with metadata for comparison. */
  channels?: ReconciliationChannel[];
}

export interface ReconciliationResult {
  /** Videos present in both reports (by video ID). */
  sharedVideos: string[];
  /** Videos unique to report A. */
  uniqueToA: string[];
  /** Videos unique to report B. */
  uniqueToB: string[];
  /** Duplicate video IDs within or across reports. */
  duplicateVideoIds: string[];
  /** Channels appearing in multiple classifications. */
  channelsInMultipleClassifications: string[];
  /** Missing or unmatched records (videos/channels in one but not the other). */
  missingRecords: { side: 'A' | 'B'; id: string; kind: 'video' | 'channel' }[];
  /** Differences in snapshot timestamps. */
  timestampDifferences: { field: string; a: string | null; b: string | null; note: string }[];
  /** Differences in view counts for shared videos. */
  viewCountDifferences: { videoId: string; viewsA: number | null; viewsB: number | null; diff: number }[];
  /** Whether totals reconcile (counts of videos/channels/views). */
  totalsReconcile: boolean;
  /** Explanation of any discrepancies. */
  discrepancyNotes: string[];
  /** Summary statistics. */
  summary: {
    sharedVideoCount: number;
    uniqueToACount: number;
    uniqueToBCount: number;
    totalVideosA: number;
    totalVideosB: number;
    sharedChannelCount: number;
    uniqueChannelsA: number;
    uniqueChannelsB: number;
  };
}

/**
 * Reconcile two report datasets.
 *
 * @param a - First report snapshot.
 * @param b - Second report snapshot.
 * @returns Reconciliation result with all identified discrepancies.
 */
export function reconcileDatasets(a: ReportSnapshot, b: ReportSnapshot): ReconciliationResult {
  const videoIdsA = new Set(a.videoIds);
  const videoIdsB = new Set(b.videoIds);

  // Shared videos
  const sharedVideos = a.videoIds.filter((id) => videoIdsB.has(id));

  // Unique to A
  const uniqueToA = a.videoIds.filter((id) => !videoIdsB.has(id));

  // Unique to B
  const uniqueToB = b.videoIds.filter((id) => !videoIdsA.has(id));

  // Duplicate video IDs
  const allIds = [...a.videoIds, ...b.videoIds];
  const seen = new Set<string>();
  const duplicateVideoIds = new Set<string>();
  for (const id of allIds) {
    if (seen.has(id)) duplicateVideoIds.add(id);
    seen.add(id);
  }

  // Channels
  const channelIdsA = new Set(a.channelIds);
  const channelIdsB = new Set(b.channelIds);
  const sharedChannels = a.channelIds.filter((id) => channelIdsB.has(id));

  // Channels in multiple classifications
  const channelsInMultipleClassifications: string[] = [];
  const channelClassificationMap = new Map<string, Set<string>>();
  for (const ch of a.channels || []) {
    if (ch.channelId) {
      if (!channelClassificationMap.has(ch.channelId)) {
        channelClassificationMap.set(ch.channelId, new Set());
      }
      for (const cls of ch.classifications || []) {
        channelClassificationMap.get(ch.channelId)!.add(cls);
      }
    }
  }
  for (const ch of b.channels || []) {
    if (ch.channelId) {
      if (!channelClassificationMap.has(ch.channelId)) {
        channelClassificationMap.set(ch.channelId, new Set());
      }
      for (const cls of ch.classifications || []) {
        channelClassificationMap.get(ch.channelId)!.add(cls);
      }
    }
  }
  for (const [channelId, classifications] of channelClassificationMap.entries()) {
    if (classifications.size > 1) {
      channelsInMultipleClassifications.push(channelId);
    }
  }

  // Missing records
  const missingRecords: { side: 'A' | 'B'; id: string; kind: 'video' | 'channel' }[] = [];
  for (const id of uniqueToB) {
    missingRecords.push({ side: 'A', id, kind: 'video' });
  }
  for (const id of uniqueToA) {
    missingRecords.push({ side: 'B', id, kind: 'video' });
  }
  for (const id of a.channelIds) {
    if (!channelIdsB.has(id)) {
      missingRecords.push({ side: 'B', id, kind: 'channel' });
    }
  }
  for (const id of b.channelIds) {
    if (!channelIdsA.has(id)) {
      missingRecords.push({ side: 'A', id, kind: 'channel' });
    }
  }

  // Timestamp differences
  const timestampDifferences: { field: string; a: string | null; b: string | null; note: string }[] = [];
  if (a.sourceSnapshotTimestamp !== b.sourceSnapshotTimestamp) {
    timestampDifferences.push({
      field: 'sourceSnapshotTimestamp',
      a: a.sourceSnapshotTimestamp || null,
      b: b.sourceSnapshotTimestamp || null,
      note: 'Reports were captured from different source snapshots. View counts and metadata may differ.',
    });
  }
  if (a.generationTimestampUtc !== b.generationTimestampUtc) {
    timestampDifferences.push({
      field: 'generationTimestampUtc',
      a: a.generationTimestampUtc || null,
      b: b.generationTimestampUtc || null,
      note: 'Reports were generated at different times.',
    });
  }

  // View count differences for shared videos
  const videoMapA = new Map((a.videos || []).map((v) => [v.videoId, v]));
  const videoMapB = new Map((b.videos || []).map((v) => [v.videoId, v]));
  const viewCountDifferences: { videoId: string; viewsA: number | null; viewsB: number | null; diff: number }[] = [];
  for (const videoId of sharedVideos) {
    const vA = videoMapA.get(videoId);
    const vB = videoMapB.get(videoId);
    const viewsA = vA?.viewCount ?? null;
    const viewsB = vB?.viewCount ?? null;
    if (viewsA !== null && viewsB !== null && viewsA !== viewsB) {
      viewCountDifferences.push({
        videoId,
        viewsA,
        viewsB,
        diff: viewsB - viewsA,
      });
    }
  }

  // Totals reconciliation check
  const totalsReconcile =
    a.uniqueVideos === b.uniqueVideos &&
    a.uniqueChannels === b.uniqueChannels &&
    a.totalSnapshotViews === b.totalSnapshotViews;

  // Discrepancy notes
  const discrepancyNotes: string[] = [];
  if (!totalsReconcile) {
    if (a.uniqueVideos !== b.uniqueVideos) {
      discrepancyNotes.push(
        `Video count differs: ${a.uniqueVideos ?? a.videoIds.length} (A) vs ${b.uniqueVideos ?? b.videoIds.length} (B). Possible causes: different search queries, different result limits, different snapshot times.`
      );
    }
    if (a.uniqueChannels !== b.uniqueChannels) {
      discrepancyNotes.push(
        `Channel count differs: ${a.uniqueChannels ?? a.channelIds.length} (A) vs ${b.uniqueChannels ?? b.channelIds.length} (B). Possible causes: different video sets, different channel resolution.`
      );
    }
    if (a.totalSnapshotViews !== b.totalSnapshotViews) {
      discrepancyNotes.push(
        `Total views differ: ${(a.totalSnapshotViews ?? 0).toLocaleString()} (A) vs ${(b.totalSnapshotViews ?? 0).toLocaleString()} (B). Possible causes: different video sets, view count changes between snapshots.`
      );
    }
  }
  if (sharedVideos.length > 0 && viewCountDifferences.length > 0) {
    discrepancyNotes.push(
      `${viewCountDifferences.length} of ${sharedVideos.length} shared video(s) have different view counts between reports. This is expected if snapshots were taken at different times.`
    );
  }
  if (uniqueToA.length > 0 || uniqueToB.length > 0) {
    discrepancyNotes.push(
      `${uniqueToA.length} video(s) unique to report A, ${uniqueToB.length} unique to report B. Reports do not share the same dataset.`
    );
  }
  if (channelsInMultipleClassifications.length > 0) {
    discrepancyNotes.push(
      `${channelsInMultipleClassifications.length} channel(s) appear in multiple classifications. This may indicate evolving commercial status or data inconsistency.`
    );
  }
  if (duplicateVideoIds.size > 0) {
    discrepancyNotes.push(
      `${duplicateVideoIds.size} duplicate video ID(s) detected. This may inflate counts.`
    );
  }
  if (discrepancyNotes.length === 0) {
    discrepancyNotes.push('No discrepancies detected. Datasets appear consistent.');
  }

  return {
    sharedVideos,
    uniqueToA,
    uniqueToB,
    duplicateVideoIds: Array.from(duplicateVideoIds),
    channelsInMultipleClassifications,
    missingRecords,
    timestampDifferences,
    viewCountDifferences,
    totalsReconcile,
    discrepancyNotes,
    summary: {
      sharedVideoCount: sharedVideos.length,
      uniqueToACount: uniqueToA.length,
      uniqueToBCount: uniqueToB.length,
      totalVideosA: a.videoIds.length,
      totalVideosB: b.videoIds.length,
      sharedChannelCount: sharedChannels.length,
      uniqueChannelsA: a.channelIds.length,
      uniqueChannelsB: b.channelIds.length,
    },
  };
}

/**
 * Convert a SavedReport to a ReportSnapshot for reconciliation.
 */
export function reportToSnapshot(report: {
  id: string;
  reportType?: string;
  reportCategory?: string;
  generationTimestampUtc?: string;
  sourceSnapshotTimestamp?: string;
  searchCategory?: string;
  uniqueChannels?: number;
  uniqueVideos?: number;
  totalSnapshotViews?: number;
  classificationMethodologyVersion?: string;
  mentions?: { videoId: string; channelId?: string; channelName?: string; viewCount?: number | null }[];
  leads?: { channelName?: string; topVideoId?: string }[];
}): ReportSnapshot {
  const mentions = report.mentions || [];
  const videoIds = mentions.map((m) => m.videoId).filter(Boolean);
  const channelIds = Array.from(
    new Set(mentions.map((m) => m.channelId || m.channelName || '').filter(Boolean))
  );

  const videos: ReconciliationVideo[] = mentions.map((m) => ({
    videoId: m.videoId,
    channelId: m.channelId,
    channelName: m.channelName,
    viewCount: m.viewCount ?? null,
  }));

  const channels: ReconciliationChannel[] = channelIds.map((id) => ({
    channelId: id,
    channelName: mentions.find((m) => (m.channelId || m.channelName) === id)?.channelName,
  }));

  return {
    reportId: report.id,
    reportType: report.reportType,
    reportCategory: report.reportCategory,
    generationTimestampUtc: report.generationTimestampUtc,
    sourceSnapshotTimestamp: report.sourceSnapshotTimestamp,
    searchCategory: report.searchCategory,
    uniqueChannels: report.uniqueChannels ?? channelIds.length,
    uniqueVideos: report.uniqueVideos ?? videoIds.length,
    totalSnapshotViews: report.totalSnapshotViews ?? mentions.reduce((s, m) => s + (m.viewCount || 0), 0),
    classificationMethodologyVersion: report.classificationMethodologyVersion,
    videoIds,
    videos,
    channelIds,
    channels,
  };
}
