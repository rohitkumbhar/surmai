package mcpserver

import (
	"encoding/json"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/google/jsonschema-go/jsonschema"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// Tools that ask the user about what is missing or unclear.
//
// Where the client can, the questions go to the user as a form (an MCP
// elicitation) and the client calls again with what they filled in. The form
// always holds everything that can be asked about, so nothing has to be
// remembered between the two calls: an answer is checked the way the arguments
// were. Other clients get the questions as an error, for the assistant to ask
// in the conversation.

const (
	// the first protocol version in which a tool can ask for input without a
	// session, by returning its questions
	inputRequestsVersion = "2026-07-28"
	formId               = "form"
)

// needsInput is returned by a tool that has to ask the user something first.
type needsInput struct{ requests mcp.InputRequestMap }

func (needsInput) Error() string { return "waiting for the user's answer" }

// canAskUser reports whether the client can show the user a form. Older
// clients take questions only over a session, which this server does not keep.
func (c *caller) canAskUser() bool {
	capabilities := c.request.ClientCapabilities()
	if c.request.ProtocolVersion() < inputRequestsVersion || capabilities == nil || capabilities.Elicitation == nil {
		return false
	}
	// a client that names neither kind takes forms
	return capabilities.Elicitation.Form != nil || capabilities.Elicitation.URL == nil
}

// formContent is what the user filled in. It comes from the client, so it is
// checked like any argument.
type formContent map[string]any

func (content formContent) text(field string) string {
	value, _ := content[field].(string)
	return strings.TrimSpace(value)
}

// formAnswer returns what the user filled in, or nil when this call does not
// answer a form. It is an error when they did not want to; outcome says what
// did not happen, such as "no trip was created".
func (c *caller) formAnswer(outcome string) (formContent, error) {
	answer, _ := c.request.Params.InputResponses[formId].(*mcp.ElicitResult)
	if answer == nil || !c.canAskUser() {
		return nil, nil
	}
	if answer.Action != "accept" {
		return nil, fmt.Errorf("the user did not fill in the form, so %s. Do not call this again unless they ask you to", outcome)
	}
	if answer.Content == nil {
		return formContent{}, nil
	}
	return answer.Content, nil
}

// formField is a field of a form: a text, or one of some choices.
type formField struct {
	name, title, description string
	value                    string // filled in already
	choices                  []string
	required                 bool
	format                   string
	maxLength                int
}

func (field formField) schema() *jsonschema.Schema {
	schema := &jsonschema.Schema{Type: "string", Title: field.title, Description: field.description, Format: field.format}
	if len(field.choices) > 0 {
		// nothing is filled in, so that the user does choose
		for _, choice := range field.choices {
			schema.Enum = append(schema.Enum, choice)
		}
		return schema
	}
	if field.required {
		schema.MinLength = new(1)
	}
	if field.maxLength > 0 {
		schema.MaxLength = new(field.maxLength)
	}
	if field.value != "" && (field.maxLength == 0 || utf8.RuneCountInString(field.value) <= field.maxLength) {
		schema.Default, _ = json.Marshal(field.value)
	}
	return schema
}

// ask puts questions to the user, with a form to answer them in, or has the
// assistant ask them. The error it gives is for the tool to return.
func (c *caller) ask(tool, outcome string, questions []string, fields []formField) error {
	list := "\n- " + strings.Join(questions, "\n- ")
	if !c.canAskUser() {
		return fmt.Errorf("%s yet. Ask the user about this, and call %s again with their answers:%s", outcome, tool, list)
	}

	schema := &jsonschema.Schema{Type: "object", Properties: map[string]*jsonschema.Schema{}}
	for _, field := range fields {
		schema.Properties[field.name] = field.schema()
		schema.PropertyOrder = append(schema.PropertyOrder, field.name)
		if field.required {
			schema.Required = append(schema.Required, field.name)
		}
	}
	return needsInput{mcp.InputRequestMap{formId: &mcp.ElicitParams{
		Mode:            "form",
		Message:         "Surmai needs to know this first:" + list,
		RequestedSchema: schema,
	}}}
}
