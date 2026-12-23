export interface UserProfile {
  readonly id: string;
  readonly name: string;
  readonly score: number;
}

export function formatGreeting(user: UserProfile): string {
  return `Hello, ${user.name} (#${user.id}) - score ${user.score}`;
}

export const sampleUser: UserProfile = {
  id: 'u-001',
  name: 'Atelier',
  score: 100,
};

// INTENTIONAL LSP CHECK: remove the comment below to verify TS type error diagnostic
// const brokenScore: number = 'not-a-number';
export const greeting = formatGreeting(sampleUser);
