export type AssistantTask =
  | "import_identity"
  | "release_names"
  | "release_identity"
  | "release_pick"
  | "book_explain"
  | "book_translate"
  | "book_recap"
  | "book_chapter"
  | "book_question"
  | "recommendations"
  | "request_recovery";

export type SpeechStatus = {
  state: "off" | "downloading" | "ready" | "failed";
  progress?: number | null;
  download_size: number;
};

export type SignInEnding = { provider: string; renew_by: string };

export type AssistantOverview = {
  autopilot: boolean;
  ready: boolean;
  signed_out: boolean;
  sign_in_ending?: SignInEnding | null;
  speech: SpeechStatus;
};

export type WebSource = { title: string; url: string };

export type RunAttempt = {
  provider: string;
  model?: string | null;
  status: "answered" | "signed_out" | "limited" | "failed" | "invalid_answer";
  duration_ms: number;
};

export type AssistantRun = {
  id: string;
  task: AssistantTask;
  title: string;
  state: "running" | "answered" | "failed" | "waiting";
  result?:
    | "imported"
    | "rejected"
    | "review"
    | "names_found"
    | "nothing_found"
    | "answered"
    | "passed"
    | "switched"
    | "retried"
    | "waiting"
    | null;
  summary?: string | null;
  provider?: string | null;
  model?: string | null;
  attempts: RunAttempt[];
  sources: WebSource[];
  request_id?: string | null;
  created_at: string;
  finished_at?: string | null;
};

export type AssistantHistory = { runs: AssistantRun[]; next?: string | null };

export type Transcription = { text: string };
