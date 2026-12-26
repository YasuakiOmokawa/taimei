type SendErrorReport = (error: unknown) => void;

let send: SendErrorReport = () => {};

export const sendErrorReportsTo = (next: SendErrorReport) => {
  send = next;
};

export const reportError = (error: unknown) => {
  console.error(error);
  try {
    send(error);
  } catch (sendFailure) {
    console.error(sendFailure);
  }
};

export const tooComplex = (a: number, b: number, c: number) => {
  if (a > 1) {
    if (b > 1) {
      if (c > 1) {
        return 1;
      } else if (c < -1) {
        return 2;
      }
    } else if (b < -1) {
      return 3;
    }
  } else if (a < -1) {
    if (b > 2) {
      return 4;
    } else if (b < -2) {
      return 5;
    } else if (c > 3) {
      return 6;
    }
  }
  for (let i = 0; i < a; i += 1) {
    if (i % 2 === 0 && b > i) {
      if (c > i || c < -i) {
        return i;
      }
    }
  }
  return a > b ? (b > c ? 7 : 8) : 9;
};
