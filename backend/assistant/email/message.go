package email

import (
	bt "backend/types"
	"fmt"
	"io"
	"regexp"
	"strings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/emersion/go-message/mail"
)

// readMessageParts fills in the bodies and attachments of an email from its
// MIME parts. The IMAP fetch and the assistant test page both read messages
// through it, so a pasted .eml is read the way a fetched one is.
func readMessageParts(app core.App, messageReader *mail.Reader, email *bt.Email) {
	for {
		part, partErr := messageReader.NextPart()
		if partErr == io.EOF {
			break
		}
		if partErr != nil {
			app.Logger().Error(fmt.Sprintf("Could not message part for %s : %v ", email.Subject, partErr))
			break
		}

		switch h := part.Header.(type) {

		case *mail.InlineHeader:
			contentType, _, _ := h.ContentType()
			b, _ := io.ReadAll(part.Body)

			switch contentType {
			case "text/plain":
				email.TextBody = string(b)
			case "text/html":
				email.HTMLBody = string(b)
			}

		case *mail.AttachmentHeader:
			filename, _ := h.Filename()
			contentType, _, _ := h.ContentType()
			b, _ := io.ReadAll(part.Body)

			email.Attachments = append(email.Attachments, bt.EmailAttachment{
				Name:     filename,
				FileType: contentType,
				Content:  b,
			})
		}
	}
}

// The formats a pasted email can be in.
const (
	PastedEml  = "eml"
	PastedHTML = "html"
	PastedText = "text"
)

// PastedEmail is an email given to the assistant test page, with the headers
// the IMAP fetch would have read from the envelope.
type PastedEmail struct {
	Email      bt.Email
	Format     string
	Recipients []string
}

var (
	headerLine  = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9-]*:`)
	knownHeader = regexp.MustCompile(`(?im)^(from|to|subject|date|received|return-path|delivered-to|message-id|mime-version|content-type):`)
	htmlTag     = regexp.MustCompile(`(?i)<(html|body|head|div|table|p|br|span|a)\b`)
)

// looksLikeEml reports whether the text starts with a block of mail headers.
func looksLikeEml(raw string) bool {
	trimmed := strings.TrimLeft(raw, "\r\n\t ")
	if !headerLine.MatchString(trimmed) {
		return false
	}
	headers := trimmed
	if end := strings.Index(strings.ReplaceAll(trimmed, "\r\n", "\n"), "\n\n"); end >= 0 {
		headers = trimmed[:end]
	}
	return knownHeader.MatchString(headers)
}

// ParsePastedEmail reads an email pasted as a raw message with headers, as
// HTML or as plain text.
func ParsePastedEmail(app core.App, raw string) (*PastedEmail, error) {
	if looksLikeEml(raw) {
		return parseEml(app, strings.TrimLeft(raw, "\r\n\t "))
	}

	pasted := &PastedEmail{Format: PastedText}
	if htmlTag.MatchString(raw) {
		pasted.Format = PastedHTML
		pasted.Email.HTMLBody = raw
	} else {
		pasted.Email.TextBody = raw
	}
	return pasted, nil
}

func parseEml(app core.App, raw string) (*PastedEmail, error) {
	messageReader, err := mail.CreateReader(strings.NewReader(raw))
	if err != nil {
		return nil, fmt.Errorf("could not read the email headers: %w", err)
	}

	pasted := &PastedEmail{Format: PastedEml}
	header := messageReader.Header

	pasted.Email.MessageId, _ = header.MessageID()
	pasted.Email.Subject, _ = header.Subject()
	pasted.Email.Date, _ = header.Date()
	if from, fromErr := header.AddressList("From"); fromErr == nil && len(from) > 0 {
		pasted.Email.From = from[0].Address
	}
	for _, key := range []string{"To", "Cc", "Bcc"} {
		addresses, _ := header.AddressList(key)
		for _, address := range addresses {
			pasted.Recipients = append(pasted.Recipients, address.Address)
		}
	}

	readMessageParts(app, messageReader, &pasted.Email)

	return pasted, nil
}
