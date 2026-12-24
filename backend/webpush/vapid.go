package webpush

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"time"
)

// Identity is the key pair this server signs with. Browsers tie a subscription
// to the public key, so changing it ends all of them.
type Identity struct {
	PublicKey  string `json:"publicKey"`
	PrivateKey string `json:"privateKey"`
}

// NewIdentity makes a key pair.
func NewIdentity() (*Identity, error) {
	private, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, err
	}
	public, err := private.PublicKey.Bytes()
	if err != nil {
		return nil, err
	}
	secret, err := private.Bytes()
	if err != nil {
		return nil, err
	}
	return &Identity{PublicKey: encode(public), PrivateKey: encode(secret)}, nil
}

func (identity Identity) key() (*ecdsa.PrivateKey, error) {
	secret, err := decode(identity.PrivateKey)
	if err != nil || len(secret) == 0 {
		return nil, errors.New("the private key cannot be read")
	}
	return ecdsa.ParseRawPrivateKey(elliptic.P256(), secret)
}

// tokenLifetime is how long a signature is good for; push services refuse more than a day.
const tokenLifetime = 12 * time.Hour

// authorization signs a request to the push service at endpoint. The contact
// is an https or mailto address the service can turn to about this server.
func (identity Identity) authorization(endpoint *url.URL, contact string, now time.Time) (string, error) {
	private, err := identity.key()
	if err != nil {
		return "", err
	}
	claims, err := json.Marshal(map[string]any{
		"aud": endpoint.Scheme + "://" + endpoint.Host,
		"exp": now.Add(tokenLifetime).Unix(),
		"sub": contact,
	})
	if err != nil {
		return "", err
	}
	signed := encode([]byte(`{"typ":"JWT","alg":"ES256"}`)) + "." + encode(claims)
	digest := sha256.Sum256([]byte(signed))
	r, s, err := ecdsa.Sign(rand.Reader, private, digest[:])
	if err != nil {
		return "", err
	}
	signature := make([]byte, 64)
	r.FillBytes(signature[:32])
	s.FillBytes(signature[32:])
	return fmt.Sprintf("vapid t=%s.%s, k=%s", signed, encode(signature), identity.PublicKey), nil
}
