// GNORM CW9: COWORK_STRICT=0 (direct legacy writes, no HITL gate, no agent mediation) is honored ONLY in
// the test runner, never in production: the Zero Blind Buttons posture cannot be switched off by config.
export const coworkStrict = (): boolean => !(process.env.COWORK_STRICT === '0' && process.env.NODE_ENV === 'test');
