const quotes = ["'", "`", '"'];

export const toLine = (name: string, value: string) => {
	if (/^[\w./:@%+,?&=~${}-]*$/.test(value)) return `${name}=${value}\n`;
	const quote = quotes.find((mark) => !value.includes(mark)) ?? '"';
	return `${name}=${quote}${value}${quote}\n`;
};

export const writeVariables = (variables: Readonly<Record<string, string>>) =>
	Object.entries(variables)
		.map(([name, value]) => toLine(name, value))
		.join("");
