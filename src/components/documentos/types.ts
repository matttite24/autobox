export type LineItem = { id: string; type: string; description: string; quantity: number; unitPrice: number; total: number };
export type Payment = { id: string; method: string; amount: number; reference?: string | null };
