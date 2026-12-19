.PHONY: build-PlanWorker
build-PlanWorker:
	python -m pip install --no-compile '.[bedrock]' --target "$(ARTIFACTS_DIR)"
