try {
  const theme = localStorage.getItem('kinokit.theme');
  if (theme === 'dark' || theme === 'light') document.documentElement.dataset.theme = theme;
} catch { /* Fall back to the system theme when browser storage is unavailable. */ }
