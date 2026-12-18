// Basic RFC 5545 RRULE shape: FREQ first, then KEY=VALUE pairs.
// Example: FREQ=WEEKLY;BYDAY=MO,WE  or  FREQ=MONTHLY;BYMONTHDAY=1
export const RRULE_PATTERN = /^FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)(;[A-Z]+=[A-Za-z0-9,+\-:]+)*$/;
