const config = {
  defaultLanguage: 'en' as const,
  defaultTheme: 'dark' as const,

  social: {
    facebook: 'https://www.facebook.com/MaryJaneRazorKaraoke', // e.g., 'https://facebook.com/zyletakaraoke'
    instagram: 'https://www.instagram.com/zyleta.karaoke', // e.g., 'https://instagram.com/zyletakaraoke'
  },

  search: {
    debounceMs: 200,
  },

  // Feature flags — toggle via GitHub UI (edit this file → commit → auto-deploy)
  features: {
    decades: true, // Show "Dekady" chip + decade sub-chips (60s–20s)
    international: true, // Show country flag sub-chips under "Zagraniczne" chip
    wishlist: true, // Wishlist feature — add songs to personal request list for karaoke host
  },
} as const;

export default config;
