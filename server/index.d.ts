export function shouldAcceptUpload(
  incoming: { revision?: number; games?: number; lifetime?: { games?: number } } | null,
  stored: { revision?: number; games?: number; lifetime?: { games?: number } } | null,
): boolean;

export function startSyncServer(options?: {
  port?: number;
  dataFile?: string;
  host?: string;
}): Promise<{ port: number; close: () => Promise<void> }>;
