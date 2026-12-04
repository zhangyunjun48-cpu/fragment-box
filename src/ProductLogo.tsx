import { useState } from 'react';
import { Box } from 'lucide-react';

export function ProductLogo() {
  const [failed, setFailed] = useState(false);
  return failed ? (
    <Box className="product-logo logo-fallback" aria-hidden="true" />
  ) : (
    <img
      className="product-logo"
      src={`${import.meta.env.BASE_URL}product-logo.png`}
      alt=""
      width="1254"
      height="1254"
      onError={() => setFailed(true)}
    />
  );
}
