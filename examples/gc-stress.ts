const retained: string[] = ["live"];

for (let index = 0; index < 2000; index++) {
  const temporary = "temporary" + " value";
  const values = [temporary, "discarded"];
  const record = { text: values[0], active: true };
  const read = () => record.text;

  if (index === 1999) {
    retained[0] = read();
  }
}

console.log(retained[0]);
