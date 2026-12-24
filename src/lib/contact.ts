/** Enlaces para llamar y escribir por WhatsApp. Los números locales de Ecuador (09…) pasan al formato internacional. */
export function contactLinks(phone: string | undefined) {
  const digits = phone?.replace(/\D/g, "") ?? "";
  if (digits.length < 7) return { tel: null, whatsapp: null };
  return { tel: `tel:${phone!.replace(/[^\d+]/g, "")}`, whatsapp: digits.length >= 9 ? `https://wa.me/${digits.replace(/^0/, "593")}` : null };
}
