/** "1 page", "3 pages". Shared by kernel messages and the interface. */
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
