/** What a goal counts and over which period (Paramètres → Objectifs words them: messages `settings.goals.*`). Client-safe. */

export const GOAL_METRICS = [{ value: "APPLICATIONS_SENT" }, { value: "OPPORTUNITIES_ADDED" }, { value: "INTERVIEWS" }, { value: "FOLLOW_UPS" }] as const;

export const GOAL_PERIODS = [{ value: "WEEK" }, { value: "MONTH" }, { value: "QUARTER" }] as const;
