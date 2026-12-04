// Only imported by isolated browser tests; never seed a user's identity.
export function prepareBrowserIdentities(runtime) {
  for (const db of Object.values(runtime.stores))
    db.setSetting(
      'audienceProfile',
      JSON.stringify({
        version: 1,
        role: 'student',
        education: 'undergraduate',
        college: '软件学院',
        major: '',
        entryYear: 2026,
        graduationYear: null,
        campus: '',
        tags: [],
      }),
    );
}
