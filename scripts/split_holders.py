
import csv
import os

def split_holders(input_csv, out_dir):
    gt15 = []
    one_to_fifteen = []
    ge5 = []
    lt5 = []
    
    with open(input_csv, mode='r') as f:
        reader = csv.DictReader(f)
        for row in reader:
            balance = int(row['balance'])
            # >15 and 1-15
            if balance > 15:
                gt15.append(row)
            elif 1 <= balance <= 15:
                one_to_fifteen.append(row)
            
            # 5 and above vs under 5
            if balance >= 5:
                ge5.append(row)
            elif 1 <= balance < 5:
                lt5.append(row)
                
    # Sort
    for lst in [gt15, one_to_fifteen, ge5, lt5]:
        lst.sort(key=lambda x: int(x['balance']), reverse=True)
    
    configs = [
        ("protardio-gt-15.csv", gt15, ['address', 'balance']),
        ("protardio-1-to-14.csv", one_to_fifteen, ['address', 'balance']),
        ("protardio-5-plus.csv", ge5, ['address', 'balance']),
        ("protardio-under-5.csv", lt5, ['address', 'balance']),
        ("protardio-5-plus-addresses.csv", ge5, ['address']),
        ("protardio-under-5-addresses.csv", lt5, ['address'])
    ]

    for filename, data, fields in configs:
        path = os.path.join(out_dir, filename)
        with open(path, mode='w', newline='') as f:
            writer = csv.DictWriter(f, fieldnames=fields, extrasaction='ignore')
            writer.writeheader()
            writer.writerows(data)
        print(f"Created {path} with {len(data)} addresses.")

if __name__ == "__main__":
    input_file = "output/protardio-all.csv"
    out_dir = "output"
    split_holders(input_file, out_dir)
