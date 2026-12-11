export function getBearerLinkToken(search = '', hash = '') {
  const fragmentToken = new URLSearchParams(String(hash).replace(/^#/, '')).get('token');
  const queryToken = new URLSearchParams(search).get('token');
  return fragmentToken || queryToken || '';
}

export function stripBearerLinkTokenFromUrl(href) {
  const url = new URL(href);
  url.searchParams.delete('token');

  if (url.hash) {
    const fragmentParams = new URLSearchParams(url.hash.slice(1));
    fragmentParams.delete('token');
    url.hash = fragmentParams.toString();
  }

  return `${url.pathname}${url.search}${url.hash}`;
}

export function clearBearerLinkTokenFromAddressBar() {
  window.history.replaceState(
    window.history.state,
    '',
    stripBearerLinkTokenFromUrl(window.location.href),
  );
}
