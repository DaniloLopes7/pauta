export type AssistStage = "email" | "password" | "verify" | "siga";

export type AssistChallenge = {
  kind: "code" | "number" | "push";
  number?: string | null;
  hint?: string | null;
  error?: string | null;
};

export type AssistState = {
  supported: boolean;
  stage: AssistStage | null;
  challenge: AssistChallenge | null;
  fallback: string | null;
};

export const ASSIST_IDLE: AssistState = {
  supported: false,
  stage: null,
  challenge: null,
  fallback: null,
};
