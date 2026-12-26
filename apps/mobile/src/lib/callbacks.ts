/** Quick choices for "call back later" on the calling screens. */
export const CALLBACK = [
  { key: '1', label: 'In 1 hour', at: () => new Date(Date.now() + 3_600_000) },
  { key: '3', label: 'In 3 hours', at: () => new Date(Date.now() + 3 * 3_600_000) },
  {
    key: 'tomorrow',
    label: 'Tomorrow 10:00',
    at: () => {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      d.setHours(10, 0, 0, 0);
      return d;
    },
  },
] as const;
export type CallbackKey = (typeof CALLBACK)[number]['key'];
