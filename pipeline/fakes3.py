"""A stand-in for the part of the boto3 S3 client the satellite modules use to list
files, so their slot-finding logic can be tested without network access."""


class FakeS3:
    """list_objects_v2 over a fixed set of keys per bucket: {bucket: [key, ...]}."""

    def __init__(self, buckets, page_size=2):
        self.buckets = buckets
        self.page_size = page_size          # small pages, so pagination is exercised
        self.listed = []

    def get_paginator(self, name):
        assert name == "list_objects_v2"
        return self

    def paginate(self, Bucket, Prefix):
        self.listed.append((Bucket, Prefix))
        keys = sorted(k for k in self.buckets.get(Bucket, []) if k.startswith(Prefix))
        for i in range(0, max(len(keys), 1), self.page_size):
            chunk = keys[i:i + self.page_size]
            yield {"Contents": [{"Key": k} for k in chunk]} if chunk else {}
