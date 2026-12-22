"""Prints shelf labels for new tools on the label printer in the back room."""
import csv
import sys


def labels(path):
    with open(path, encoding="utf-8") as rows:
        for row in csv.DictReader(rows):
            yield f"{row['code']}  {row['name']}"


if __name__ == "__main__":
    for label in labels(sys.argv[1]):
        print(label)
