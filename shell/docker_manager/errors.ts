// Stable UI-facing error response and Docker diagnostic mapping.

export const CODES = {
  DOCKER_UNAVAILABLE: "DOCKER_UNAVAILABLE",
  DOCKER_IMAGE_IN_USE: "DOCKER_IMAGE_IN_USE",
  DOCKER_NOT_FOUND: "DOCKER_NOT_FOUND",
  INVALID_INPUT: "INVALID_INPUT",
  INVALID_URL: "INVALID_URL",
  INVALID_IMAGE: "INVALID_IMAGE",
  INSTANCE_NOT_FOUND: "INSTANCE_NOT_FOUND",
  REMOTE_UNREACHABLE: "REMOTE_UNREACHABLE",
  OPERATION_IN_PROGRESS: "OPERATION_IN_PROGRESS",
  UNKNOWN: "UNKNOWN",
} as const;

export type ErrorCode = (typeof CODES)[keyof typeof CODES];

export interface ErrorResponse {
  code: ErrorCode;
  message: string;
}

export function toErrorResponse(err: unknown): ErrorResponse {
  if (
    err &&
    typeof err === "object" &&
    "code" in err &&
    "message" in err &&
    typeof (err as ErrorResponse).code === "string" &&
    typeof (err as ErrorResponse).message === "string"
  ) {
    return err as ErrorResponse;
  }
  const message = err instanceof Error ? err.message : String(err ?? "Unknown error");
  const code = mapDockerError(err, message);
  return { code, message };
}

function mapDockerError(err: unknown, message: string): ErrorCode {
  if (err && typeof err === "object" && "statusCode" in err) {
    const statusCode = (err as { statusCode: number }).statusCode;
    if (statusCode === 404) return CODES.DOCKER_NOT_FOUND;
    if (statusCode === 409) return CODES.DOCKER_IMAGE_IN_USE;
  }
  if (
    /connect ECONNREFUSED|Cannot connect to the Docker daemon|docker daemon|pipe.*docker/i.test(
      message
    )
  ) {
    return CODES.DOCKER_UNAVAILABLE;
  }
  return CODES.UNKNOWN;
}
