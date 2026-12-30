// Conversation names. A direct message thread sorts the two ids so both people land in the same one.
export const dmThread = (a: string, b: string) => `dm:${[a, b].sort().join(":")}`;
export const squadThread = (squadId: string) => `squad:${squadId}`;
export const sargeThreadOf = (userId: string) => `sarge:${userId}`;
