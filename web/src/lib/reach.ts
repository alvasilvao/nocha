// What a job may use outside this computer, or an agent may give its jobs (components/ReachChips.tsx).

/** there: false for a connector its rules name that isn't set up. */
export type Reach = { web: boolean; connectors: { id: string; name: string; there: boolean }[] }

/** Who can use a connector, or the web: jobs, and agents whose limits allow it. dms: agents that have it in their DM. */
export type Users = { jobs: { name: string; label: string; icon: string; agent: string }[]; agents: { id: string; label: string; icon: string }[]; dms: string[] }
