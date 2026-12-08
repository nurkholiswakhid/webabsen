export class WebAbsenError extends Error {
  constructor(
    public code: string,
    message: string,
    public statusCode: number,
    public eligibleForMakeup = false,
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export const platformErrors = {
  unauthorized: () =>
    new WebAbsenError("UNAUTHORIZED", "Sesi Anda telah berakhir.", 401),
  forbidden: () =>
    new WebAbsenError(
      "FORBIDDEN",
      "Anda tidak memiliki izin untuk tindakan ini.",
      403,
    ),
  validation: (message = "Data yang dikirim tidak valid.") =>
    new WebAbsenError("VALIDATION_ERROR", message, 400),
  notFound: () =>
    new WebAbsenError("RESOURCE_NOT_FOUND", "Data tidak ditemukan.", 404),
};
