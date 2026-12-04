import type { AudienceProfile } from './types.js';

export function missingIdentity(profile: AudienceProfile): string[] {
  if (!profile.role) return ['身份类别'];
  if (profile.role !== 'student') return [];
  return [
    ...(!profile.education ? ['学历层次'] : []),
    ...(!profile.college.trim() ? ['学院'] : []),
    ...(profile.entryYear === null ? ['入学年份'] : []),
  ];
}
export const identityComplete = (profile: AudienceProfile) => missingIdentity(profile).length === 0;
