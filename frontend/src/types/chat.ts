export interface ChatOptions {
  questions: { intent: string; label: string; needs_junction: boolean }[];
  junctions: { id: string; name: string }[];
  free_questions: boolean;
  max_question_length: number;
}

/** Either a typed question, or the intent of a button with its parameters. */
export type ChatQuestion = { question: string } | { intent: string; junction_id?: string; count?: number };

export interface ChatAlert {
  junction: string;
  lane_id: string;
  direction: string;
  density: number;
  limit: number;
  started_at: number;
  cleared_at: number | null;
  active: boolean;
}

export interface ChatAnswer {
  intent: string;
  title: string;
  text: string;
  ok: boolean;
  facts: { label: string; value: string }[];
  items: ChatAlert[];
  data_time: number | null;
}

export interface ChatResult {
  status: 'answered' | 'need_junction' | 'prediction' | 'change_request' | 'off_topic' | 'help' | 'unavailable';
  source: 'button' | 'words' | 'ai' | null;
  reply: string;
  answers: ChatAnswer[];
  show_questions: boolean;
}
