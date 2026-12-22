package ai

import (
	"backend/settings"
	bt "backend/types"
	"context"
	"encoding/json"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/invopop/jsonschema"
	"github.com/openai/openai-go/v3"
	"github.com/openai/openai-go/v3/option"
	"github.com/openai/openai-go/v3/responses"
)

type Ai struct {
	Config *bt.OpenAiEndpointConfig
}

func TestConnection(app core.App, prompt string) (string, error) {

	config, err := settings.FetchAiConfig(app)

	if err != nil {
		return "", err
	}

	ctx := context.Background()
	client := openai.NewClient(
		option.WithAPIKey(config.ApiKey),
		option.WithBaseURL(config.Endpoint),
	)
	resp, err := client.Responses.New(ctx, responses.ResponseNewParams{
		Input: responses.ResponseNewParamsInputUnion{OfString: openai.String(prompt)},
		Model: config.Model,
	})

	if err != nil {
		return "", err
	}

	llmResponse := resp.OutputText()
	return llmResponse, nil
}

func GenerateSchema[T any]() map[string]any {

	reflector := jsonschema.Reflector{
		AllowAdditionalProperties: false,
		DoNotReference:            true,
	}
	var v T
	schema := reflector.Reflect(v)

	data, _ := json.Marshal(schema)
	var result map[string]any
	_ = json.Unmarshal(data, &result)
	return result
}

type CallResult[T any] struct {
	Result T
	Err    error
}

func Call[ResponseSchema any](app core.App, instructions string, input string, resultChan chan<- CallResult[ResponseSchema]) {
	responseSchema := GenerateSchema[ResponseSchema]()

	go func() {
		raw, err := Complete(app, instructions, NewContent(input), responseSchema)
		if err != nil {
			resultChan <- CallResult[ResponseSchema]{Err: err}
			return
		}

		var result ResponseSchema
		err = json.Unmarshal([]byte(raw), &result)

		if err != nil {
			resultChan <- CallResult[ResponseSchema]{Err: err}
			return
		}

		resultChan <- CallResult[ResponseSchema]{Result: result}
	}()
}

// Complete sends the instructions and the content to the configured model,
// asking for a JSON answer in the given schema, and returns the model's text as
// it came back. Call parses it; the assistant test page shows it unparsed.
func Complete(app core.App, instructions string, content Content, responseSchema map[string]any) (string, error) {
	config, err := settings.FetchAiConfig(app)
	if err != nil {
		return "", err
	}

	ctx := context.Background()
	client := openai.NewClient(
		option.WithAPIKey(config.ApiKey),
		option.WithBaseURL(config.Endpoint),
	)
	resp, err := client.Responses.New(ctx, responses.ResponseNewParams{
		//Temperature:  openai.Float(0.1),
		Instructions: openai.String(instructions + content.rule()),
		Input:        responses.ResponseNewParamsInputUnion{OfString: openai.String(content.String())},
		Model:        config.Model,
		Text: responses.ResponseTextConfigParam{
			Format: responses.ResponseFormatTextConfigParamOfJSONSchema(
				"response",
				responseSchema,
			),
		},
	})
	if err != nil {
		return "", err
	}

	return resp.OutputText(), nil
}
