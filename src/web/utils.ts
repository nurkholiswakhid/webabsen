import { z } from "zod";

export const pinSchema = z
  .string()
  .regex(/^\d{6,10}$/, "PIN harus terdiri dari 6 sampai 10 angka.")
  .refine(
    (value) => !/^(\d)\1+$/.test(value),
    "PIN tidak boleh semua angka sama.",
  )
  .refine((value) => {
    const ascending = [...value].every(
      (digit, index, digits) =>
        index === 0 || Number(digit) === Number(digits[index - 1]) + 1,
    );
    const descending = [...value].every(
      (digit, index, digits) =>
        index === 0 || Number(digit) === Number(digits[index - 1]) - 1,
    );
    return !ascending && !descending;
  }, "PIN tidak boleh berurutan.")
  .refine(
    (value) => !/^(\d{2})\1+$/.test(value),
    "PIN tidak boleh pola berulang.",
  );

export const reasonSchema = (minimum: number) =>
  z.string().trim().min(minimum, `Tuliskan minimal ${minimum} karakter.`);

export function mapGeolocationError(error: GeolocationPositionError) {
  if (error.code === error.PERMISSION_DENIED) {
    return {
      code: "LOKASI-IZIN-DITOLAK",
      message: "Izinkan akses lokasi lalu coba lagi.",
    };
  }
  return {
    code: "LOKASI-GPS-NONAKTIF",
    message: "Aktifkan GPS lalu coba lagi.",
  };
}

export function neutralizeCsvFormula(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}
