import { TextField } from "@/components/text-field";
import type { AnyFieldApi } from "@tanstack/react-form";
import { useId } from "react";
import type { QuestionType } from "@/db/schema";

export type QuestionOptionValue = {
  optionText: string;
  isCorrect: boolean;
};

type QuestionFormFieldsProps = {
  questionTypeField: AnyFieldApi;
  questionTextField: AnyFieldApi;
  answerField: AnyFieldApi;
  optionsField: AnyFieldApi;
  /** Present only on the edit page of a stored multiple-choice question. */
  onShuffleOptions?: () => void;
  isShuffling?: boolean;
};

function fieldErrorMessage(field: AnyFieldApi): string | undefined {
  if (!field.state.meta.isTouched) return undefined;
  const error = field.state.meta.errors[0] as
    | string
    | { message?: string }
    | undefined;
  if (error === undefined) return undefined;
  return typeof error === "string" ? error : error.message;
}

export function QuestionFormFields({
  questionTypeField,
  questionTextField,
  answerField,
  optionsField,
  onShuffleOptions,
  isShuffling = false,
}: QuestionFormFieldsProps) {
  const idPrefix = useId();
  const questionType = questionTypeField.state.value as QuestionType;
  const options = (optionsField.state.value ?? []) as QuestionOptionValue[];
  const optionsError = fieldErrorMessage(optionsField);

  const updateOption = (index: number, next: QuestionOptionValue) => {
    optionsField.handleChange(
      options.map((option, i) => (i === index ? next : option)),
    );
  };

  const setCorrectOption = (index: number) => {
    optionsField.handleChange(
      options.map((option, i) => ({ ...option, isCorrect: i === index })),
    );
  };

  const addOption = () => {
    optionsField.handleChange([
      ...options,
      { optionText: "", isCorrect: false },
    ]);
  };

  return (
    <>
      <TextField field={questionTextField} label="Question" multiline />
      <fieldset className="fieldset">
        <legend className="fieldset-legend">Question type</legend>
        <select
          className="select"
          name={questionTypeField.name}
          value={questionType}
          onBlur={() => questionTypeField.handleBlur()}
          onChange={(e) => {
            const nextType = e.target.value as QuestionType;
            questionTypeField.handleChange(nextType);
            if (nextType === "multiple_choice" && options.length < 2) {
              optionsField.handleChange([
                ...options,
                ...Array.from(
                  { length: 2 - options.length },
                  () => ({ optionText: "", isCorrect: false }),
                ),
              ]);
            }
          }}
        >
          <option value="free_text">Free text</option>
          <option value="multiple_choice">Multiple choice</option>
        </select>
      </fieldset>
      {questionType === "free_text" ? (
        <TextField field={answerField} label="Answer" multiline />
      ) : (
        <div className="my-2 space-y-3">
          {options.map((option, index) => {
            const label = `Option ${index + 1}`;
            const textInputId = `${idPrefix}-option-${index}`;
            const radioId = `${idPrefix}-correct-${index}`;
            return (
              <div className="flex items-end gap-2" key={index}>
                <div className="grow">
                  <label className="label" htmlFor={textInputId}>
                    {label}
                  </label>
                  <input
                    id={textInputId}
                    type="text"
                    className="input"
                    value={option.optionText}
                    onBlur={() => optionsField.handleBlur()}
                    onChange={(e) =>
                      updateOption(index, {
                        ...option,
                        optionText: e.target.value,
                      })
                    }
                  />
                </div>
                <label
                  className="label cursor-pointer gap-1"
                  htmlFor={radioId}
                >
                  <input
                    id={radioId}
                    type="radio"
                    className="radio"
                    name={`${optionsField.name}-correct`}
                    aria-label={`${label} is correct`}
                    checked={option.isCorrect}
                    onChange={() => setCorrectOption(index)}
                  />
                  Correct
                </label>
              </div>
            );
          })}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-sm"
              onClick={addOption}
            >
              Add option
            </button>
            {onShuffleOptions && (
              <button
                type="button"
                className="btn btn-sm"
                disabled={isShuffling}
                onClick={onShuffleOptions}
              >
                {isShuffling && (
                  <span
                    className="loading loading-spinner"
                    aria-hidden="true"
                  ></span>
                )}
                Shuffle options
              </button>
            )}
          </div>
          {optionsError && <p className="label text-error">{optionsError}</p>}
        </div>
      )}
    </>
  );
}
