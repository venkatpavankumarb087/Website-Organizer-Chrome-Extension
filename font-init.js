(() => {
  const curated = {
    newsreader: 'Newsreader:ital,opsz,wght@1,6..72,400..700',
    playfair: 'Playfair+Display:ital,wght@0,600;1,600',
    lora: 'Lora:ital,wght@0,500;1,500',
    merriweather: 'Merriweather:ital,wght@0,400;1,400',
    cinzel: 'Cinzel:wght@600',
    inter: 'Inter:wght@400;600',
    roboto: 'Roboto:wght@400;500',
    outfit: 'Outfit:wght@500',
    'plus-jakarta': 'Plus+Jakarta+Sans:wght@500;700',
    'space-grotesk': 'Space+Grotesk:wght@500;700',
    'fira-code': 'Fira+Code:wght@500',
    caveat: 'Caveat:wght@600'
  };
  let family = curated.newsreader;
  try {
    const savedId = localStorage.getItem('websiteOrganizerFontPreference');
    if (curated[savedId]) {
      family = curated[savedId];
    } else if (savedId && savedId.startsWith('import:')) {
      const names = JSON.parse(localStorage.getItem('websiteOrganizerCustomImportedFontsV1') || '[]');
      const savedName = Array.isArray(names)
        ? names.find(name => typeof name === 'string' && 'import:' + name.toLowerCase() === savedId)
        : null;
      if (savedName) family = encodeURIComponent(savedName).replace(/%20/g, '+') + ':wght@400;500;600;700';
    }
  } catch {}
  const fontLink = document.createElement('link');
  fontLink.id = 'active-font-stylesheet';
  fontLink.rel = 'stylesheet';
  fontLink.href = 'https://fonts.googleapis.com/css2?family=' + family + '&display=swap';
  document.head.append(fontLink);
})();