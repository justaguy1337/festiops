# DynamoDB and Lambda worker

## Optional graph and memory providers

`synapse.providers.NeptuneGraph.connect(endpoint, scope, snapshot, relations)` uses an explicitly supplied Neptune Data endpoint. Use a separate owner/event scope and immutable snapshot identifier, call `project(state, tasks)` with the authoritative engine checkpoint, then use the graph provider in an Engine. Projection queries use bound parameters and traversal is checked against registered relations. Stored fact history and direct downstream tasks can be accessed explicitly. The default engine continues to use NetworkX.

`synapse.providers.AgentCoreMemory.connect(memory_id)` uses the configured boto3 identity and a pre-existing AgentCore memory. It writes exact observations under a hashed scope, with extraction disabled; reads use actor/session scoping and pagination. Use `current_observations` to compare returned observations with the authoritative engine state. The persistent local alternative is `SQLiteMemory(path)`. These optional adapters have mocked-client tests; credentials, IAM configuration, Neptune networking, provisioning and live tests are pending. The local worker does not automatically synchronize cloud projections or memory.

Official APIs: [Neptune openCypher](https://docs.aws.amazon.com/neptune/latest/userguide/opencypher-parameterized-queries.html), [AgentCore create event](https://docs.aws.amazon.com/bedrock-agentcore/latest/APIReference/API_CreateEvent.html), [AgentCore list events](https://docs.aws.amazon.com/bedrock-agentcore/latest/APIReference/API_ListEvents.html).

An external vendor or notification transport can implement `ActionProvider.deliver` or be supplied to `ConfiguredActionProvider`. The explicitly approved action must be delivered through `EventStore.deliver_action`, which checks current revision and approval and passes a stable idempotency key. The transport must enforce its own timeout, credential handling, remote schema and idempotency. Local HTTP routes always use simulated delivery; no external API endpoints are configured.

The [SAM template](infrastructure/template.yaml) defines the DynamoDB table, stream-triggered Lambda, execution role and an SQS destination for discarded stream records. AWS resource creation and hosted verification remain pending. The FastAPI dashboard uses SQLite. The DynamoDB store exposes Python methods for trusted event producers, including `create_event`, `start_plan`, `update_stock`, `run` and `retry`.

## Verify without creating AWS resources

```powershell
python -m pip install -e ".[aws-test,test]"
python -m unittest discover -s tests -v
```

The AWS tests use boto3 with Moto for DynamoDB and DynamoDB Streams. They feed emitted stream records into the production handler and check selective recovery, concurrent update rollback, duplicate delivery, lease expiry, bounded retry and preservation of the previous plan after publication failure.

With `cfn-lint` and the SAM CLI installed, validate and build the template locally. The container build needs Docker and access to public build images and Python packages. The commands below validate configuration and produce local build artifacts.

```powershell
cfn-lint infrastructure/template.yaml
sam build --use-container --template-file infrastructure/template.yaml
```

## Static hosting rewrite for `/demo`

Not applied yet. The frontend is a single `index.html`; `frontend/src/main.tsx` picks the landing page or the dashboard from the path. Vite dev and preview already fall back to `index.html`, so `/demo` loads and refreshes locally. A static host such as Amplify Hosting or S3 with CloudFront returns 404 for `/demo` unless it has this rewrite:

| Source | Target | Type |
|---|---|---|
| `/demo` | `/index.html` | Rewrite, status 200 |

Keep the query string and hash so `/demo?event=<id>#synapse` still opens the same view. Hashes never reach the server.

## Settings for live verification

| Setting | Value to provide |
|---|---|
| `AWS_PROFILE` | Name of an existing signed-in AWS CLI profile for the intended test account. An IAM Identity Center or assume-role profile works. |
| `AWS_REGION` | Region in which the account can call the selected chat model and Titan Text Embeddings V2. Also used for the eventual worker stack. |
| `BEDROCK_MODEL_ID` | Exact Bedrock model ID or inference profile ID/ARN with non-streaming Converse tool use enabled in that region. |
| `BedrockModelResources` | For an authorized hosted build, the IAM resource ARNs for the chat model or inference profile, including any underlying foundation-model ARNs required for cross-Region inference. The template grants the regional Titan model and the account's default project separately. |

The profile used for a standalone live model check needs `bedrock:InvokeModel` for the selected chat model or profile, `amazon.titan-embed-text-v2:0`, and the account's default Bedrock project. The eventual Lambda uses its own execution role. These settings supply a model identifier and authorization scope. Keep credentials in the local AWS profile. [Converse permissions](https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_Converse.html) · [InvokeModel permissions](https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_InvokeModel.html) · [Cross-Region profile permissions](https://docs.aws.amazon.com/bedrock/latest/userguide/geographic-cross-region-inference.html)

```powershell
$env:AWS_PROFILE = '<profile-name>'
$env:AWS_REGION = '<region>'
$env:BEDROCK_MODEL_ID = '<model-or-inference-profile-id>'
aws sso login --profile $env:AWS_PROFILE  # For an IAM Identity Center profile
aws sts get-caller-identity --profile $env:AWS_PROFILE
python -m pip install -e ".[bedrock]"
python -m festiops.demo --bedrock
```

The final command invokes real Bedrock inference and can incur inference charges. It uses the local GiftChain scenario and needs no DynamoDB or Lambda stack. Full hosted verification additionally needs an approved test stack or an existing compatible table and worker. On that stack, run the same `create_event` → `start_plan` → `update_stock` sequence via `DynamoEventStore` and poll `run` for terminal status and trace. The expected recovery executes allocation, budget and fulfilment while reusing venue and schedule.

If Titan `InvokeModel` returns `ThrottlingException` on the first embedding, inspect the applied quota under **Service Quotas → Amazon Bedrock** in the region used by FestiOps. Look for **On-demand model inference requests per minute for Amazon Titan Text Embeddings V2**. Model status `ACTIVE` confirms catalog availability. The applied quota and a successful inference call are separate checks. If the applied quota is zero or repeated throttling continues with no competing traffic, use the AWS request ID from the CLI when contacting AWS Support. [Bedrock quotas](https://docs.aws.amazon.com/bedrock/latest/userguide/quotas.html) · [Bedrock 429 troubleshooting](https://docs.aws.amazon.com/bedrock/latest/userguide/troubleshooting-api-error-codes.html)

The new AWS experience's Free Plan documents a cross-Region feature restriction. For a Stockholm account subject to that restriction, use the in-Region Nova Lite ID `amazon.nova-lite-v1:0` once Titan inference is available. The EU inference profile can be listed separately from invocation eligibility. [AWS new experience service limits](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html) · [Nova Lite regional availability](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-lite.html)

## Storage and retry behavior

The table groups immutable checkpoints, run items and update receipts under each event partition. One transaction accepts a stock update, stores the new checkpoint and queues recovery. Publication checks event revision, active run, lease token and lease expiry in a transaction. Jobs that outlive their active revision are treated as superseded. The worker reports the first retryable record's sequence number; deterministic planning failures are persisted and acknowledged. The stream retains discarded delivery metadata in the configured queue after the bounded delivery window. [DynamoDB transaction limits](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Constraints.html) · [Lambda stream failure handling](https://docs.aws.amazon.com/lambda/latest/dg/services-dynamodb-batchfailurereporting.html)

This fixture-scale storage profile limits a checkpoint or trace payload to 350 KiB and retains checkpoints for inspection. A larger production workload needs a retention policy and an external artifact store. Hosted API authentication and routing are separate milestones.
