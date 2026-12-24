export type LineItem = { id: string; type: string; description: string; quantity: number; unitPrice: number; total: number };
export type Payment = { id: string; method: string; amount: number; reference?: string | null };

/** Como en la app: «#128». Los números con prefijo (COT-0001, VTA-…) van tal cual. */
export const docNumber = (number: string) => (/^\d/.test(number) ? `#${number}` : number);
