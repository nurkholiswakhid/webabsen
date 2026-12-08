export type ApiEnvelope<T> = {
  data: T;
  meta?: { server_time?: string; pagination?: unknown };
};

export type ApiErrorPayload = {
  code: string;
  message: string;
  eligible_for_makeup?: boolean;
  audit_reference_id?: string;
  details?: Record<string, unknown>;
};

export class ApiError extends Error {
  constructor(
    public status: number,
    public payload: ApiErrorPayload,
  ) {
    super(payload.message);
  }
}

const baseUrl = "/api/v1";

async function readError(response: Response): Promise<ApiErrorPayload> {
  try {
    const body = (await response.json()) as { error?: ApiErrorPayload };
    if (body.error) return body.error;
  } catch {
    // The fallback keeps network and proxy failures in the platform error shape.
  }
  return {
    code: response.status === 401 ? "UNAUTHORIZED" : "SISTEM-GALAT",
    message:
      response.status === 401
        ? "Sesi Anda telah berakhir. Masuk kembali."
        : "Terjadi gangguan. Silakan coba lagi.",
  };
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const method = options.method ?? "GET";
  const mutation = ["POST", "PUT", "PATCH", "DELETE"].includes(method);
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    credentials: "include",
    headers: {
      Accept: "application/json",
      ...(mutation ? { "X-Requested-With": "XMLHttpRequest" } : {}),
      ...options.headers,
    },
  });

  if (!response.ok)
    throw new ApiError(response.status, await readError(response));

  if (response.status === 204) return undefined as T;
  const body = (await response.json()) as ApiEnvelope<T> | T;
  if (typeof body === "object" && body !== null && "data" in body) {
    return (body as ApiEnvelope<T>).data;
  }
  return body as T;
}

export async function apiBlob(path: string): Promise<Blob> {
  const response = await fetch(`${baseUrl}${path}`, {
    credentials: "include",
  });
  if (!response.ok) {
    throw new ApiError(response.status, await readError(response));
  }
  return response.blob();
}
