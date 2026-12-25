/** Казахстанский номер в международном виде без «+»: 8 701… и 701… → 7701…. */
export function phoneDigits(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('8')) return `7${digits.slice(1)}`;
  if (digits.length === 10) return `7${digits}`;
  return digits;
}

export const telUrl = (phone: string) => `tel:+${phoneDigits(phone)}`;
export const whatsappUrl = (phone: string) => `https://wa.me/${phoneDigits(phone)}`;
