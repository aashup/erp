/**
 * The signed-in session, readable outside React. Kept apart from the stores so the API client
 * and the stores do not import each other.
 */
interface Session {
  token: string | null;
  userId: string | null;
  financialYearId: string | null;
  onExpired: () => void;
}

export const session: Session = { token: null, userId: null, financialYearId: null, onExpired: () => {} };
