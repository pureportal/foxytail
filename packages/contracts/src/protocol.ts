export type ServerCapabilities = {
  server_id: string;
  api_version: string;
  delivery: string[];
  video_transcoding: boolean;
  assistant: boolean;
  speech: boolean;
};

export type ConnectionOptions = { server_id: string; public_url: string; local_http: boolean };

export type CreatedApiToken = { id: string; name: string; token: string };

export type DeviceTokens = {
  access_token: string;
  token_type: string;
  expires_in: number;
  refresh_token: string;
  refresh_expires_in: number;
  scope: string;
  server_id: string;
  session_id: string;
};

export type DiscoverImage = { data_url: string };

export type LyricLine = { start_ms?: number | null; text: string };

export type Lyrics = {
  file_id: string;
  source_fingerprint: string;
  fingerprint: string;
  timed: boolean;
  lines: LyricLine[];
};
