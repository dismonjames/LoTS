try {
  const value: any = null;
  console.log(value.name);
} catch (error) {
  console.log(error.message);
}
try {
  const value: any = 10;
  value();
} catch (error) {
  console.log(error.message);
}
