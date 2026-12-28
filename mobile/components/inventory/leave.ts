import type { Href, Router } from 'expo-router';

/** Go back after saving or deleting. A page opened from a link has nothing behind it. */
export const leave = (router: Router, fallback: Href) => (router.canGoBack() ? router.back() : router.replace(fallback));
