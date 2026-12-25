/** What a Zidl server can switch on or off for a key. */
export type Feature = 'annotate' | 'pin-bug' | 'share'

/** Everything. Used with no key, and when the server cannot be reached. */
export const ALL_FEATURES: Feature[] = ['annotate', 'pin-bug', 'share']
