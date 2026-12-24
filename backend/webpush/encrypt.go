// Package webpush sends messages to a browser through its maker's push
// service: it encrypts them for the one browser that can read them (RFC 8291,
// RFC 8188) and signs the request as coming from this server (VAPID, RFC 8292).
//
// The push service sees that a message was sent and when, not what it says.
package webpush

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"fmt"
	"strings"
)

// MaxPayload is the longest message every push service has to take: 4096 bytes
// less the header, the padding mark and the authentication tag.
const MaxPayload = 4096 - headerLength - 1 - 16

const (
	recordSize   = 4096
	saltLength   = 16
	keyLength    = 65 // an uncompressed P-256 point
	headerLength = saltLength + 4 + 1 + keyLength
)

// Keys are what a browser gives for encrypting to it: its public key and a
// secret both sides mix in, base64url encoded.
type Keys struct {
	P256dh string `json:"p256dh"`
	Auth   string `json:"auth"`
}

func (keys Keys) parse() (*ecdh.PublicKey, []byte, error) {
	point, err := decode(keys.P256dh)
	if err != nil {
		return nil, nil, fmt.Errorf("the public key is not base64url: %w", err)
	}
	public, err := ecdh.P256().NewPublicKey(point)
	if err != nil {
		return nil, nil, fmt.Errorf("the public key is not a P-256 point: %w", err)
	}
	secret, err := decode(keys.Auth)
	if err != nil {
		return nil, nil, fmt.Errorf("the secret is not base64url: %w", err)
	}
	if len(secret) != 16 {
		return nil, nil, errors.New("the secret is not 16 bytes long")
	}
	return public, secret, nil
}

// Valid reports what is wrong with the keys, if anything.
func (keys Keys) Valid() error {
	_, _, err := keys.parse()
	return err
}

// decode reads base64url with or without padding, as browsers differ.
func decode(value string) ([]byte, error) {
	return base64.RawURLEncoding.DecodeString(strings.TrimRight(value, "="))
}

func encode(value []byte) string { return base64.RawURLEncoding.EncodeToString(value) }

// encrypt returns the request body for a message to a browser. Every message
// gets a key pair and a salt of its own.
func encrypt(message []byte, keys Keys) ([]byte, error) {
	private, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	salt := make([]byte, saltLength)
	if _, err := rand.Read(salt); err != nil {
		return nil, err
	}
	return encryptWith(message, keys, private, salt)
}

func encryptWith(message []byte, keys Keys, private *ecdh.PrivateKey, salt []byte) ([]byte, error) {
	if len(message) > MaxPayload {
		return nil, fmt.Errorf("the message is %d bytes long, more than %d", len(message), MaxPayload)
	}
	browser, secret, err := keys.parse()
	if err != nil {
		return nil, err
	}
	shared, err := private.ECDH(browser)
	if err != nil {
		return nil, err
	}
	public := private.PublicKey().Bytes()

	// RFC 8291, section 3.4
	info := "WebPush: info\x00" + string(browser.Bytes()) + string(public)
	input, err := hkdf.Key(sha256.New, shared, secret, info, 32)
	if err != nil {
		return nil, err
	}
	// RFC 8188, section 2.2
	key, err := hkdf.Key(sha256.New, input, salt, "Content-Encoding: aes128gcm\x00", 16)
	if err != nil {
		return nil, err
	}
	nonce, err := hkdf.Key(sha256.New, input, salt, "Content-Encoding: nonce\x00", 12)
	if err != nil {
		return nil, err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}

	body := make([]byte, 0, headerLength+len(message)+1+gcm.Overhead())
	body = append(body, salt...)
	body = binary.BigEndian.AppendUint32(body, recordSize)
	body = append(body, keyLength)
	body = append(body, public...)
	// 2 marks the last record, and it is the only one
	plain := append(append(make([]byte, 0, len(message)+1), message...), 2)
	return gcm.Seal(body, nonce, plain, nil), nil
}
